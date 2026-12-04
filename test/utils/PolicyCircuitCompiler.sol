// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

/// @notice Compiles a few fixed policy templates into TapeOut NAND netlists.
/// Netlist format (read from live X Layer circuits, Phase 4B): 7 bytes per gate =
///   [type:1 (0x00 = NAND)][inputA node:3][inputB node:3], big-endian node numbers.
/// Nodes 2 .. 2+nIn-1 are circuit inputs; each gate creates the next node; outputs are the last gates.
/// Every template ends with a double-inverter buffer so the output is the last gate.
library PolicyCircuitCompiler {
    uint256 internal constant F = type(uint256).max;     // symbolic constant false
    uint256 internal constant T = type(uint256).max - 1; // symbolic constant true

    struct Builder {
        bytes nl;
        uint256 next;
        uint256 nIn;
        uint256 usedMask; // which inputs are referenced
    }

    function create(uint256 nIn) internal pure returns (Builder memory b) {
        b.next = 2 + nIn;
        b.nIn = nIn;
    }

    function inp(uint256 bit) internal pure returns (uint256) { return 2 + bit; }

    function nand(Builder memory b, uint256 x, uint256 y) internal pure returns (uint256 n) {
        require(x < b.next && y < b.next && x >= 2 && y >= 2, "bad ref");
        if (x < 2 + b.nIn) b.usedMask |= uint256(1) << (x - 2);
        if (y < 2 + b.nIn) b.usedMask |= uint256(1) << (y - 2);
        b.nl = bytes.concat(b.nl, bytes1(0x00), bytes3(uint24(x)), bytes3(uint24(y)));
        n = b.next;
        b.next += 1;
    }

    function not_(Builder memory b, uint256 x) internal pure returns (uint256) {
        if (x == F) return T;
        if (x == T) return F;
        return nand(b, x, x);
    }

    function and_(Builder memory b, uint256 x, uint256 y) internal pure returns (uint256) {
        if (x == F || y == F) return F;
        if (x == T) return y;
        if (y == T) return x;
        uint256 n = nand(b, x, y);
        return nand(b, n, n);
    }

    function or_(Builder memory b, uint256 x, uint256 y) internal pure returns (uint256) {
        if (x == T || y == T) return T;
        if (x == F) return y;
        if (y == F) return x;
        return nand(b, not_(b, x), not_(b, y));
    }

    /// value(bits firstBit..firstBit+width-1) > K, built LSB to MSB.
    function gtConst(Builder memory b, uint256 firstBit, uint256 width, uint256 k) internal pure returns (uint256 gt) {
        gt = F;
        for (uint256 i = 0; i < width; i++) {
            uint256 x = inp(firstBit + i);
            gt = ((k >> i) & 1) == 0 ? or_(b, x, gt) : and_(b, x, gt);
        }
    }

    function leConst(Builder memory b, uint256 firstBit, uint256 width, uint256 k) internal pure returns (uint256) {
        return not_(b, gtConst(b, firstBit, width, k));
    }

    function finish(Builder memory b, uint256 out) internal pure returns (bytes memory) {
        if (out == T || out == F) {
            uint256 one = nand(b, inp(0), nand(b, inp(0), inp(0)));
            out = out == T ? one : nand(b, one, one);
        }
        // AND in a tautology (x NAND NOT x = 1) for every unused input so each input is wired.
        for (uint256 i = 0; i < b.nIn; i++) {
            if ((b.usedMask >> i) & 1 == 0) {
                uint256 x = inp(i);
                uint256 one = nand(b, x, nand(b, x, x));
                out = and_(b, out, one);
            }
        }
        uint256 n1 = nand(b, out, out);
        nand(b, n1, n1); // output buffer: last gate == out
        return b.nl;
    }

    // ---------------- templates (input layout = PolicyInput) ----------------

    /// size <= k
    function sizeLe(uint256 k) internal pure returns (bytes memory nl, uint32 nIn) {
        Builder memory b = create(16);
        nl = finish(b, leConst(b, 0, 16, k));
        nIn = 16;
    }

    /// size <= k AND exactInput AND zeroForOne == dir
    function sizeLeExactInDir(uint256 k, bool dir) internal pure returns (bytes memory nl, uint32 nIn) {
        Builder memory b = create(18);
        uint256 s = leConst(b, 0, 16, k);
        uint256 d = dir ? inp(16) : not_(b, inp(16));
        nl = finish(b, and_(b, and_(b, s, inp(17)), d));
        nIn = 18;
    }

    /// size <= kEarly OR (minutes >= tMin AND size <= kLate)
    function launchGuard(uint256 kEarly, uint256 tMin, uint256 kLate) internal pure returns (bytes memory nl, uint32 nIn) {
        require(tMin >= 1, "tMin");
        Builder memory b = create(34);
        uint256 early = leConst(b, 0, 16, kEarly);
        uint256 late = and_(b, gtConst(b, 18, 16, tMin - 1), leConst(b, 0, 16, kLate));
        nl = finish(b, or_(b, early, late));
        nIn = 34;
    }

    // ---------------- reference semantics ----------------
    function refSizeLe(uint256 size, uint256 k) internal pure returns (bool) { return size <= k; }

    function refSizeLeExactInDir(uint256 size, bool zf, bool exin, uint256 k, bool dir) internal pure returns (bool) {
        return size <= k && exin && zf == dir;
    }

    function refLaunchGuard(uint256 size, uint256 mins, uint256 kEarly, uint256 tMin, uint256 kLate)
        internal pure returns (bool)
    {
        return size <= kEarly || (mins >= tMin && size <= kLate);
    }
}
