// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

/// @notice The fixed input vector every policy circuit reads (LSB-first, TapeOut EVAL-ABI):
///   bits  0-15  size   : |amountSpecified| in policy units of the SPECIFIED token, rounded UP, saturated
///   bit   16    zeroForOne
///   bit   17    exactInput (amountSpecified < 0)
///   bits 18-33  minutes since the pool was initialized, saturated
/// A circuit with nIn inputs receives ceil(nIn/8) bytes; bits beyond nIn are ignored by TapeOut.
library PolicyInput {
    uint256 internal constant MAX_FIELD = 0xFFFF;
    uint256 internal constant MAX_BITS = 34;

    function encode(uint256 size, bool zeroForOne, bool exactInput, uint256 mins, uint256 nBytes)
        internal
        pure
        returns (bytes memory out)
    {
        if (size > MAX_FIELD) size = MAX_FIELD;
        if (mins > MAX_FIELD) mins = MAX_FIELD;
        uint256 v = size | (zeroForOne ? uint256(1) << 16 : 0) | (exactInput ? uint256(1) << 17 : 0) | (mins << 18);
        out = new bytes(nBytes);
        for (uint256 i = 0; i < nBytes; i++) {
            // forge-lint: disable-next-line(unsafe-typecast)
            out[i] = bytes1(uint8(v >> (8 * i))); // explicit truncation to one byte is intended
        }
    }

    /// ceil(amount / unit), saturated to 16 bits. Rounding up closes the "cap + (unit-1) wei" gap.
    function sizeUnits(uint256 amount, uint256 unit) internal pure returns (uint256 s) {
        s = amount / unit;
        if (amount % unit != 0) s += 1;
        if (s > MAX_FIELD) s = MAX_FIELD;
    }
}
