// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

/// Negative-path stand-in for a TapeOut processor (failure-mode tests only).
contract MockProcessor {
    enum Mode { ALLOW, DENY, BAD_VALUE, TWO_BYTES, REVERT, BURN_GAS, WRITE_STATE, RAW_32_BYTES, BIG_RETURN }
    Mode public mode;
    uint256 public counter;

    function setMode(Mode m) external { mode = m; }

    function circuitInfo(uint256) external pure returns (uint256, uint256, uint256, uint256) {
        return (32, 1, 0, 208);
    }

    function eval(uint256, bytes calldata) external returns (bytes memory) {
        Mode m = mode;
        if (m == Mode.ALLOW) return hex"01";
        if (m == Mode.DENY) return hex"00";
        if (m == Mode.BAD_VALUE) return hex"02";
        if (m == Mode.TWO_BYTES) return hex"0101";
        if (m == Mode.REVERT) revert("boom");
        if (m == Mode.BURN_GAS) { uint256 x; while (true) { x++; } }
        if (m == Mode.WRITE_STATE) { counter++; return hex"01"; }
        if (m == Mode.BIG_RETURN) { assembly { return(0, 200000) } } // 200 KB "return bomb"
        assembly { mstore(0, 1) return(0, 32) } // RAW_32_BYTES
    }
}
