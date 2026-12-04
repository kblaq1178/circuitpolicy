// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";
import {BeforeSwapDelta} from "@uniswap/v4-core/src/types/BeforeSwapDelta.sol";
import {PolicyInput} from "./PolicyInput.sol";

/// @notice Benchmark: identical semantics to TapeOutGateHook, written as ordinary configurable Solidity.
contract ConfigurableSizeCapHook {
    struct HookSwapParams {
        bool zeroForOne;
        int256 amountSpecified;
        uint160 sqrtPriceLimitX96;
    }

    address public immutable POOL_MANAGER;
    uint256 public immutable UNIT;
    address public owner;
    uint16 public capUnits;

    event OwnershipTransferred(address indexed previousOwner, address indexed newOwner);
    event CapUpdated(uint16 previousCap, uint16 newCap);

    error ZeroAddress();
    error BadPolicy();
    error NotPoolManager();
    error NotOwner();
    error SwapRejected(uint256 sizeUnits, uint256 capUnits);

    constructor(address poolManager, uint16 cap, uint256 unit) {
        if (poolManager == address(0)) revert ZeroAddress();
        if (unit == 0 || cap == type(uint16).max) revert BadPolicy();
        POOL_MANAGER = poolManager;
        UNIT = unit;
        capUnits = cap;
        owner = msg.sender;
        emit OwnershipTransferred(address(0), msg.sender);
        emit CapUpdated(0, cap);
    }

    function setCap(uint16 cap) external {
        if (msg.sender != owner) revert NotOwner();
        if (cap == type(uint16).max) revert BadPolicy();
        emit CapUpdated(capUnits, cap);
        capUnits = cap;
    }

    function renounceOwnership() external {
        if (msg.sender != owner) revert NotOwner();
        emit OwnershipTransferred(owner, address(0));
        owner = address(0);
    }

    function beforeSwap(address, PoolKey calldata, HookSwapParams calldata params, bytes calldata)
        external
        view
        returns (bytes4, BeforeSwapDelta, uint24)
    {
        if (msg.sender != POOL_MANAGER) revert NotPoolManager();
        int256 a = params.amountSpecified;
        uint256 amount = a < 0 ? uint256(-a) : uint256(a);
        uint256 units = PolicyInput.sizeUnits(amount, UNIT);
        if (units > capUnits) revert SwapRejected(units, capUnits);
        return (this.beforeSwap.selector, BeforeSwapDelta.wrap(0), 0);
    }
}
