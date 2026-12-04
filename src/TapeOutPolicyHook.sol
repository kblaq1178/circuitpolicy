// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";
import {BeforeSwapDelta} from "@uniswap/v4-core/src/types/BeforeSwapDelta.sol";
import {TapeOutEval} from "./TapeOutEval.sol";
import {PolicyInput} from "./PolicyInput.sol";

interface ITapeOutFactoryView {
    function isCPU(address) external view returns (bool);
}

interface ITapeOutCircuitsView {
    function circuitInfo(uint256 id) external view returns (uint32 nIn, uint32 nOut, uint32 nState, uint32 gateCount);
    function netlist(uint256 id) external view returns (bytes memory);
}

interface IPoolManagerInit {
    function initialize(PoolKey memory key, uint160 sqrtPriceX96) external returns (int24 tick);
}

/// @notice ONE reusable Uniswap v4 hook; each pool binds its OWN independently published TapeOut circuit.
/// No owner, no setters, no funds.
///
/// Phase 5 binding model (closes the Phase 4B bind front-run):
///   * The ONLY way to create a pool that uses this hook is `bindAndInitialize`, which stores the policy
///     and calls PoolManager.initialize in the same call.
///   * v4-core's Hooks.beforeInitialize is guarded by `noSelfCall`: when the hook itself is msg.sender to
///     PoolManager.initialize, the beforeInitialize callback is skipped. Every OTHER initializer reaches
///     `beforeInitialize` below, which always reverts. So no pool can exist for this hook without a policy,
///     and a policy can never be attached to a pool someone else created.
///   * Residual: anyone may call bindAndInitialize for any PoolKey first (same as racing pool creation in
///     any v4 deployment). The creator is stored and emitted so traders can verify who bound the policy.
/// Permissions: beforeInitialize | beforeSwap.
contract TapeOutPolicyHook {
    struct HookSwapParams {
        bool zeroForOne;
        int256 amountSpecified;
        uint160 sqrtPriceLimitX96;
    }

    struct Policy {
        address creator;
        address processor;
        uint256 circuitId;
        uint32 nIn;
        uint8 inputBytes;
        uint64 initTime;
        uint256 unit0;
        uint256 unit1;
        uint256 gasLimit;
        bytes32 netlistHash;
    }

    uint256 public constant MAX_GATES = 1000;
    address public immutable POOL_MANAGER;
    address public immutable TAPEOUT_FACTORY;

    mapping(bytes32 => Policy) internal _policies;

    event PolicyBound(
        bytes32 indexed poolId,
        address indexed creator,
        address indexed processor,
        uint256 circuitId,
        uint256 unit0,
        uint256 unit1,
        bytes32 netlistHash,
        uint64 initTime
    );

    error ZeroAddress();
    error NotPoolManager();
    error WrongHook();
    error AlreadyBound();
    error BadUnit();
    error NotTapeOutProcessor();
    error UnsupportedCircuit();
    error NotBound();
    error InitializeOnlyThroughHook();
    error SwapRejectedByPolicy(bytes32 poolId, uint256 sizeUnits);

    constructor(address poolManager, address tapeoutFactory) {
        if (poolManager == address(0) || tapeoutFactory == address(0)) revert ZeroAddress();
        POOL_MANAGER = poolManager;
        TAPEOUT_FACTORY = tapeoutFactory;
    }

    function poolIdOf(PoolKey calldata key) public pure returns (bytes32) {
        return keccak256(abi.encode(key)); // identical to v4-core PoolIdLibrary.toId
    }

    function policyOf(bytes32 poolId) external view returns (Policy memory) {
        return _policies[poolId];
    }

    /// @notice Bind a published circuit as the pool's permanent trading policy AND create the pool, atomically.
    /// @param unit0 policy unit of token0 in its smallest denomination (e.g. 1e15 = 0.001 of an 18-dec token)
    /// @param unit1 policy unit of token1
    function bindAndInitialize(
        PoolKey calldata key,
        uint160 sqrtPriceX96,
        address processor,
        uint256 circuitId,
        uint256 unit0,
        uint256 unit1
    ) external returns (int24 tick) {
        if (address(key.hooks) != address(this)) revert WrongHook();
        bytes32 id = poolIdOf(key);
        if (_policies[id].creator != address(0)) revert AlreadyBound();
        if (unit0 == 0 || unit1 == 0) revert BadUnit();
        if (!ITapeOutFactoryView(TAPEOUT_FACTORY).isCPU(processor)) revert NotTapeOutProcessor();
        (uint32 nIn, uint32 nOut, uint32 nState, uint32 gates) = ITapeOutCircuitsView(processor).circuitInfo(circuitId);
        if (nIn == 0 || nIn > PolicyInput.MAX_BITS || nOut != 1 || nState != 0 || gates == 0 || gates > MAX_GATES) {
            revert UnsupportedCircuit();
        }
        uint256 gasLimit = 80_000 + uint256(gates) * 3_000;
        // nIn <= 34 (checked above) => nBytes <= 5: the uint8 cast cannot truncate.
        // forge-lint: disable-next-line(unsafe-typecast)
        uint8 nBytes = uint8((uint256(nIn) + 7) / 8);
        TapeOutEval.decide(processor, circuitId, new bytes(nBytes), gasLimit); // must evaluate cleanly
        bytes32 h = keccak256(ITapeOutCircuitsView(processor).netlist(circuitId));
        // uint64 seconds overflows in ~5.8e11 years: the cast cannot truncate.
        // forge-lint: disable-next-line(unsafe-typecast)
        uint64 t = uint64(block.timestamp);
        _policies[id] = Policy({
            creator: msg.sender,
            processor: processor,
            circuitId: circuitId,
            nIn: nIn,
            inputBytes: nBytes,
            initTime: t,
            unit0: unit0,
            unit1: unit1,
            gasLimit: gasLimit,
            netlistHash: h
        });
        emit PolicyBound(id, msg.sender, processor, circuitId, unit0, unit1, h, t);
        // PoolManager skips our beforeInitialize because msg.sender == hook (Hooks.noSelfCall).
        // Reverts (and undoes the binding) if the pool already exists or the key is invalid.
        tick = IPoolManagerInit(POOL_MANAGER).initialize(key, sqrtPriceX96);
    }

    /// @notice Reached only when someone other than this hook initializes a pool that names it: always rejected.
    function beforeInitialize(address, PoolKey calldata, uint160) external pure returns (bytes4) {
        revert InitializeOnlyThroughHook();
    }

    function beforeSwap(address, PoolKey calldata key, HookSwapParams calldata params, bytes calldata)
        external
        view
        returns (bytes4, BeforeSwapDelta, uint24)
    {
        if (msg.sender != POOL_MANAGER) revert NotPoolManager();
        bytes32 id = poolIdOf(key);
        Policy storage p = _policies[id];
        if (p.creator == address(0)) revert NotBound();
        bool exactInput = params.amountSpecified < 0;
        int256 a = params.amountSpecified;
        // sign checked on the line above; -int256.min overflows and panics (fail-closed)
        // forge-lint: disable-next-line(unsafe-typecast)
        uint256 amount = exactInput ? uint256(-a) : uint256(a); // int256.min panics: fail-closed
        // The cap always measures the SPECIFIED token: input for exact-in, output for exact-out.
        bool specifiedIs0 = (exactInput == params.zeroForOne);
        uint256 size = PolicyInput.sizeUnits(amount, specifiedIs0 ? p.unit0 : p.unit1);
        uint256 mins = (block.timestamp - p.initTime) / 60;
        bytes memory input = PolicyInput.encode(size, params.zeroForOne, exactInput, mins, p.inputBytes);
        if (!TapeOutEval.decide(p.processor, p.circuitId, input, p.gasLimit)) revert SwapRejectedByPolicy(id, size);
        return (this.beforeSwap.selector, BeforeSwapDelta.wrap(0), 0);
    }
}
