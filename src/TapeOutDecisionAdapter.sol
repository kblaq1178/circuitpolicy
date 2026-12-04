// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {TapeOutEval} from "./TapeOutEval.sol";

/// @notice Binds one fixed TapeOut circuit at deploy time and evaluates it fail-closed.
/// Holds no funds, has no owner, never calls anything except STATICCALL to the fixed processor.
abstract contract TapeOutDecisionAdapter {
    bytes4 internal constant EVAL_SELECTOR = 0x934d06ea;         // eval(uint256,bytes)
    bytes4 internal constant CIRCUIT_INFO_SELECTOR = 0x084d60f1; // circuitInfo(uint256)

    address public immutable PROCESSOR;
    uint256 public immutable CIRCUIT_ID;
    uint256 public immutable INPUT_BYTES;
    uint256 public immutable CIRCUIT_GAS_LIMIT;

    error NoProcessorCode();
    error InvalidCircuit(uint256 circuitId);
    error BadInputLength(uint256 got, uint256 expected);

    constructor(address processor, uint256 circuitId, uint256 expectedInputBits, uint256 gasLimit) {
        if (processor.code.length == 0) revert NoProcessorCode(); // also rejects address(0)
        // Bounded calls (Phase 5): Solidity's high-level `(ok, data) = x.staticcall(..)` copies ALL return
        // data into memory, so a hostile processor could make deployment expensive. Here at most 64 bytes
        // of circuitInfo are copied and nothing of eval's return data; both calls get a fixed gas budget.
        bytes memory infoCd = abi.encodeWithSelector(CIRCUIT_INFO_SELECTOR, circuitId);
        bool ok;
        uint256 rds;
        uint256 nIn = 0;
        uint256 nOut = 0;
        assembly {
            ok := staticcall(gasLimit, processor, add(infoCd, 0x20), mload(infoCd), 0, 0)
            rds := returndatasize()
            if and(ok, iszero(lt(rds, 64))) {
                let p := mload(0x40)
                returndatacopy(p, 0, 64)
                nIn := mload(p)
                nOut := mload(add(p, 0x20))
            }
        }
        if (!ok || rds < 64) revert InvalidCircuit(circuitId);
        if (nIn != expectedInputBits || nOut != 1) revert InvalidCircuit(circuitId);
        uint256 nBytes = (expectedInputBits + 7) / 8;
        bytes memory evalCd = abi.encodeWithSelector(EVAL_SELECTOR, circuitId, new bytes(nBytes));
        assembly {
            ok := staticcall(gasLimit, processor, add(evalCd, 0x20), mload(evalCd), 0, 0)
        }
        if (!ok) revert InvalidCircuit(circuitId);
        PROCESSOR = processor;
        CIRCUIT_ID = circuitId;
        INPUT_BYTES = nBytes;
        CIRCUIT_GAS_LIMIT = gasLimit;
    }

    function _decide(bytes memory input) internal view returns (bool) {
        // TapeOut zero-pads short input and ignores extra bytes, so length is enforced here.
        if (input.length != INPUT_BYTES) revert BadInputLength(input.length, INPUT_BYTES);
        return TapeOutEval.decide(PROCESSOR, CIRCUIT_ID, input, CIRCUIT_GAS_LIMIT);
    }
}
