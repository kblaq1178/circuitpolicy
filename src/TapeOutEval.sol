// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

/// @notice Fail-closed, bounded evaluation of a one-output TapeOut circuit via STATICCALL.
library TapeOutEval {
    bytes4 internal constant EVAL_SELECTOR = 0x934d06ea; // eval(uint256,bytes)

    error InsufficientGasForCircuit();
    error CircuitCallFailed();
    error UnexpectedOutput(uint256 returnSize);

    /// @return allow true for output 0x01, false for 0x00; reverts on anything else.
    function decide(address proc, uint256 circuitId, bytes memory input, uint256 gasLimit)
        internal
        view
        returns (bool)
    {
        // Guarantee the callee can receive its full budget (EIP-150 63/64 rule), so an
        // out-of-gas inside the circuit can never be engineered by the caller to look like a result.
        if (gasleft() < (gasLimit * 64) / 63 + 10_000) revert InsufficientGasForCircuit();
        bytes memory cd = abi.encodeWithSelector(EVAL_SELECTOR, circuitId, input);
        bool ok;
        uint256 rds;
        assembly {
            // retSize = 0: no return data is copied into our memory before its size is checked,
            // so an oversized return ("return bomb") costs the callee, not us.
            ok := staticcall(gasLimit, proc, add(cd, 0x20), mload(cd), 0, 0)
            rds := returndatasize()
        }
        if (!ok) revert CircuitCallFailed();
        if (rds != 96) revert UnexpectedOutput(rds); // abi.encode(bytes) of 1 byte = 96 bytes
        uint256 offset;
        uint256 len;
        uint256 word;
        assembly {
            let p := mload(0x40)
            returndatacopy(p, 0, 96)
            offset := mload(p)
            len := mload(add(p, 0x20))
            word := mload(add(p, 0x40))
        }
        if (offset != 0x20 || len != 1 || (word << 8) != 0) revert UnexpectedOutput(rds);
        uint256 v = word >> 248;
        if (v == 1) return true;
        if (v == 0) return false;
        revert UnexpectedOutput(rds);
    }
}
