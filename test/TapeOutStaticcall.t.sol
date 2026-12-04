// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {Test, console2} from "forge-std/Test.sol";

/// Read-only feasibility test: can a deployed TapeOut processor on X Layer be called
/// through STATICCALL (the context a Uniswap v4 hook or any `view` function uses)?
/// Nothing here deploys to mainnet or sends a transaction: everything runs on a local fork.

interface ITapeOutProcessor {
    // Declared `view`: Solidity will compile calls through this interface to STATICCALL.
    function eval(uint256 circuitId, bytes calldata input) external view returns (bytes memory);
    function circuitInfo(uint256 circuitId) external view returns (uint256, uint256, uint256, uint256);
}

interface IOwnable { function owner() external view returns (address); }
interface IBeacon { function implementation() external view returns (address); }
interface ISafe { function getThreshold() external view returns (uint256); function getOwners() external view returns (address[] memory); }
interface IWOKB { function deposit() external payable; }

/// Minimal caller that measures gas of a raw STATICCALL.
contract StaticCaller {
    function rawStatic(address target, bytes calldata data)
        external view returns (bool ok, bytes memory ret, uint256 gasUsed)
    {
        uint256 g0 = gasleft();
        (ok, ret) = target.staticcall(data);
        gasUsed = g0 - gasleft();
    }

    /// Same call as a hook would write it: through a `view` interface.
    function viewEval(address proc, uint256 id, bytes calldata input) external view returns (bytes memory) {
        return ITapeOutProcessor(proc).eval(id, input);
    }
}

contract TapeOutStaticcallTest is Test {
    // Default pin = the block used in the Phase 3/4 browser experiments.
    // Public RPCs may not serve old state; override with:  $env:FORK_BLOCK = "<recent block>"
    uint256 constant DEFAULT_FORK_BLOCK = 77_561_888;

    address constant FACTORY  = 0x1f09DAeFA827f02CBb40967cc91b259763760761;
    address constant SAFE     = 0xB3D85b42A045c1A88D800CAD0F55d2566a4D3138; // factory owner seen on-chain
    address constant PROC_PD  = 0xfdBAb05882Fad8556e4f64f74e8532e95CcE7CAc; // ProofDrop processor
    address constant PROC_TG  = 0xB57A16b229594393D6aed95FD3279442c470De8d; // TapeGate processor
    address constant BEACON   = 0xf70d1ed4f62CF3780157B0b421b7E2F45bD0991C;
    address constant BEACON_IMPL = 0x977f217887E085D298Cb3819cDAD5A0ee35F29B2;
    address constant WOKB     = 0xe538905cf8410324e03A5A23C1c177a474D59b2b;

    bytes4 constant EVAL_SELECTOR = 0x934d06ea;
    bytes32 constant ERC1967_IMPL_SLOT = 0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc;

    StaticCaller caller;

    function setUp() public {
        uint256 forkBlock = vm.envOr("FORK_BLOCK", DEFAULT_FORK_BLOCK);
        vm.createSelectFork(vm.rpcUrl("xlayer"), forkBlock);
        caller = new StaticCaller();
        console2.log("fork block", block.number);
    }

    // ---- 1. Network, addresses, selector -------------------------------------------------
    function test_01_networkAndCode() public view {
        assertEq(block.chainid, 196, "not X Layer mainnet");
        assertGt(PROC_PD.code.length, 0, "ProofDrop processor has no code");
        assertGt(PROC_TG.code.length, 0, "TapeGate processor has no code");
        assertEq(bytes4(keccak256("eval(uint256,bytes)")), EVAL_SELECTOR, "selector mismatch");
    }

    // ---- 2. Expected output + STATICCALL success + gas -----------------------------------
    function _evalStatic(address proc, uint256 id, bytes memory input)
        internal view returns (bool ok, bytes memory out, uint256 gasUsed)
    {
        bytes memory ret;
        (ok, ret, gasUsed) = caller.rawStatic(proc, abi.encodeWithSelector(EVAL_SELECTOR, id, input));
        out = ok ? abi.decode(ret, (bytes)) : ret;
    }

    function test_02_publishedOutputsUnderStaticcall() public view {
        (bool ok1, bytes memory o1, uint256 g1) = _evalStatic(PROC_PD, 1, hex"7b6200");
        (bool ok2, bytes memory o2, uint256 g2) = _evalStatic(PROC_PD, 1, hex"9ed200");
        assertTrue(ok1 && ok2, "STATICCALL to eval failed");
        assertEq(o1, hex"7d01", "circuit 1 output differs from published 0x7d01");
        assertEq(o2, hex"5901", "circuit 1 output differs from published 0x5901");
        console2.log("gas eval(1,0x7b6200) under STATICCALL", g1);
        console2.log("gas eval(1,0x9ed200) under STATICCALL", g2);
    }

    function test_03_viewInterfacePathCompilesAndRuns() public view {
        // This is exactly how hook code would call it: an interface marked `view`.
        bytes memory o = caller.viewEval(PROC_PD, 1, hex"7b6200");
        assertEq(o, hex"7d01");
    }

    // ---- 3. Repeated execution consistency -----------------------------------------------
    function test_04_repeatedExecutionIsConsistent() public view {
        (, bytes memory first, uint256 gFirst) = _evalStatic(PROC_PD, 1, hex"7b6200");
        for (uint256 i = 0; i < 5; i++) {
            (bool ok, bytes memory o, uint256 g) = _evalStatic(PROC_PD, 1, hex"7b6200");
            assertTrue(ok);
            assertEq(o, first, "non-deterministic output");
            assertEq(g, gFirst, "gas varies between identical calls");
        }
    }

    // ---- 4. Realistic decision-sized circuits (TapeGate) ---------------------------------
    function test_05_decisionCircuitGas() public view {
        (uint256 ins2,,, uint256 gates2) = ITapeOutProcessor(PROC_TG).circuitInfo(2);
        (bool ok2, bytes memory o2, uint256 g2) = _evalStatic(PROC_TG, 2, hex"00000000");
        (uint256 ins4,,, uint256 gates4) = ITapeOutProcessor(PROC_TG).circuitInfo(4);
        (bool ok4, bytes memory o4, uint256 g4) = _evalStatic(PROC_TG, 4, hex"00");
        assertTrue(ok2 && ok4);
        console2.log("TapeGate c2 inputs/gates/gas", ins2, gates2, g2);
        console2.log("TapeGate c4 inputs/gates/gas", ins4, gates4, g4);
        console2.logBytes(o2);
        console2.logBytes(o4);
    }

    // ---- 5. Invalid inputs ----------------------------------------------------------------
    function test_06_invalidCircuitRevertsCheaply() public view {
        (bool ok, bytes memory ret, uint256 g) = _evalStatic(PROC_PD, 9999, hex"7b6200");
        assertFalse(ok, "nonexistent circuit should revert");
        assertEq(keccak256(ret), keccak256(abi.encodeWithSignature("Error(string)", "no circuit")));
        console2.log("gas for invalid circuit revert", g);
    }

    function test_07_wrongInputLengthIsNotRejected() public view {
        // Documents a hazard found in Phase 4: missing input bytes are treated as zeros and
        // extra bytes are ignored. A hook MUST validate input length itself.
        (bool okShort, bytes memory oShort,) = _evalStatic(PROC_PD, 1, hex"");
        (bool okLong,  bytes memory oLong,)  = _evalStatic(PROC_PD, 1, hex"7b6200ffff");
        assertTrue(okShort, "short input reverted (behaviour changed?)");
        assertTrue(okLong,  "long input reverted (behaviour changed?)");
        assertEq(oLong, hex"7d01", "extra bytes changed the result");
        console2.logBytes(oShort);
    }

    // ---- 6. Control: the harness really detects state writes ----------------------------
    function test_08_controlStateWriteFailsUnderStaticcall() public view {
        (bool ok,,) = caller.rawStatic(WOKB, abi.encodeWithSelector(IWOKB.deposit.selector));
        assertFalse(ok, "a state-writing call should fail under STATICCALL");
    }

    // ---- 7. Can the processor's implementation change? ----------------------------------
    function test_09_upgradePaths() public view {
        assertEq(IBeacon(BEACON).implementation(), BEACON_IMPL, "beacon implementation moved");
        assertEq(IOwnable(BEACON).owner(), address(0), "beacon has an owner: processors upgradeable");
        assertEq(vm.load(BEACON_IMPL, ERC1967_IMPL_SLOT), bytes32(0), "implementation is itself a proxy");
        // Processor bytecode embeds the beacon address (immutable).
        assertTrue(_contains(PROC_PD.code, abi.encodePacked(BEACON)), "processor does not reference beacon");
        // The factory is still upgradeable by a Safe; it cannot alter deployed processors' beacon.
        assertEq(IOwnable(FACTORY).owner(), SAFE);
        console2.log("factory Safe threshold", ISafe(SAFE).getThreshold());
        console2.log("factory Safe owners", ISafe(SAFE).getOwners().length);
    }

    function _contains(bytes memory hay, bytes memory needle) internal pure returns (bool) {
        if (needle.length > hay.length) return false;
        for (uint256 i = 0; i <= hay.length - needle.length; i++) {
            bool m = true;
            for (uint256 j = 0; j < needle.length; j++) {
                if (hay[i + j] != needle[j]) { m = false; break; }
            }
            if (m) return true;
        }
        return false;
    }
}
