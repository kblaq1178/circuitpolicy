// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";
import {BeforeSwapDelta} from "@uniswap/v4-core/src/types/BeforeSwapDelta.sol";
import {TapeOutDecisionAdapter} from "./TapeOutDecisionAdapter.sol";
import {PolicyInput} from "./PolicyInput.sol";

/// @notice Phase 4A hook (one fixed circuit, cap supplied as a circuit input). Kept for regression.
/// Semantics: the SPECIFIED amount (input for exact-in, output for exact-out), in units of UNIT,
/// rounded up, must be <= CAP_UNITS. Assumes both pool tokens share decimals (see PolicyHook for
/// per-token units).
contract TapeOutGateHook is TapeOutDecisionAdapter {
    struct HookSwapParams {
        bool zeroForOne;
        int256 amountSpecified;
        uint160 sqrtPriceLimitX96;
    }

    address public immutable POOL_MANAGER;
    uint16 public immutable CAP_UNITS;
    uint256 public immutable UNIT;

    error NotPoolManager();
    error BadPolicy();
    error SwapRejectedByCircuit(uint256 sizeUnits, uint256 capUnits);

    constructor(address poolManager, address processor, uint256 circuitId, uint256 gasLimit, uint16 capUnits, uint256 unit)
        TapeOutDecisionAdapter(processor, circuitId, 32, gasLimit)
    {
        if (poolManager == address(0) || unit == 0 || capUnits == type(uint16).max) revert BadPolicy();
        POOL_MANAGER = poolManager;
        CAP_UNITS = capUnits;
        UNIT = unit;
    }

    function beforeSwap(address, PoolKey calldata, HookSwapParams calldata params, bytes calldata)
        external
        view
        returns (bytes4, BeforeSwapDelta, uint24)
    {
        if (msg.sender != POOL_MANAGER) revert NotPoolManager();
        int256 a = params.amountSpecified;
        uint256 amount = a < 0 ? uint256(-a) : uint256(a); // type(int256).min: checked negation panics (fail-closed)
        uint256 units = PolicyInput.sizeUnits(amount, UNIT);
        uint16 cap = CAP_UNITS;
        // units <= 0xFFFF after saturation, so the uint8 casts below lose nothing beyond the intended byte split
        bytes memory input = abi.encodePacked(uint8(units), uint8(units >> 8), uint8(cap), uint8(cap >> 8));
        if (!_decide(input)) revert SwapRejectedByCircuit(units, cap);
        return (this.beforeSwap.selector, BeforeSwapDelta.wrap(0), 0);
    }
}
