// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {Test, console2} from "forge-std/Test.sol";
import {IHooks} from "@uniswap/v4-core/src/interfaces/IHooks.sol";
import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";
import {Currency} from "@uniswap/v4-core/src/types/Currency.sol";
import {TapeOutPolicyHook} from "../src/TapeOutPolicyHook.sol";
import {HookAddress} from "../script/HookAddress.sol";
import {DemoToken} from "../script/DemoToken.sol";
import {PolicyCircuitCompiler as C} from "./utils/PolicyCircuitCompiler.sol";

// ---- minimal interfaces of the DEPLOYED Uniswap v4 periphery on X Layer (source: Uniswap v4-periphery /
// universal-router, main branch; encodings proven below against the deployed bytecode at the pinned block)
interface IPermit2 {
    function approve(address token, address spender, uint160 amount, uint48 expiration) external;
    function allowance(address user, address token, address spender) external view returns (uint160, uint48, uint48);
}
interface IPositionManagerX {
    function modifyLiquidities(bytes calldata unlockData, uint256 deadline) external payable;
    function nextTokenId() external view returns (uint256);
    function getPositionLiquidity(uint256 tokenId) external view returns (uint128);
    function ownerOf(uint256 tokenId) external view returns (address);
    function poolManager() external view returns (address);
    function permit2() external view returns (address);
}
interface IUniversalRouterX {
    function execute(bytes calldata commands, bytes[] calldata inputs, uint256 deadline) external payable;
}
interface IV4QuoterX {
    struct QuoteExactSingleParams { PoolKey poolKey; bool zeroForOne; uint128 exactAmount; bytes hookData; }
    function quoteExactInputSingle(QuoteExactSingleParams memory p) external returns (uint256 amountOut, uint256 gasEstimate);
    function quoteExactOutputSingle(QuoteExactSingleParams memory p) external returns (uint256 amountIn, uint256 gasEstimate);
}
interface IStateViewX {
    function getLiquidity(bytes32 poolId) external view returns (uint128);
}
interface IFactoryB {
    function createCPU(string calldata, string calldata, string calldata, uint256, uint256) external payable returns (address, address);
    function bem() external view returns (address);
}
interface ITransistorsB { function mint(uint256 id, uint256 amount) external payable; }
interface ICircuitsB {
    function tapeout(bytes calldata nl, uint32 nIn, uint32 nOut) external payable returns (uint256);
    function TAPEOUT_FEE() external view returns (uint256);
}
interface IERC20B {
    function approve(address, uint256) external returns (bool);
    function balanceOf(address) external view returns (uint256);
}

/// Scope B: liquidity through the official PositionManager, swaps through the official Universal Router,
/// quotes through the official V4Quoter, all against a pool created and bound by OUR hook to a REAL TapeOut circuit.
contract TapeOutScopeBTest is Test {
    uint256 constant FORK_BLOCK = 77_561_888;
    address constant PERMIT2 = 0x000000000022D473030F116dDEE9F6B43aC78BA3;
    address constant POSM = 0xcF1EAFC6928dC385A342E7C6491d371d2871458b;
    address constant QUOTER = 0x8928074CA1b241D8Ec02815881c1Af11E8bC5219;
    address constant STATE_VIEW = 0x76Fd297e2D437cd7f76d50F01AfE6160f86e9990;
    address constant UR_A = 0xDa00aE15d3A71466517129255255db7c0c0956d3; // "Universal Router"
    address constant UR_B = 0x8B844f885672f333Bc0042cB669255f93a4C1E6b; // "Universal Router 2.1.1"
    address constant UR_C = 0x1cd182C94fcF42277B80DBB9060F88024809E61E; // "Universal Router 2.1.2"

    // v4-periphery Actions / universal-router Commands (values from the official source)
    uint8 constant DECREASE_LIQUIDITY = 0x01;
    uint8 constant MINT_POSITION = 0x02;
    uint8 constant BURN_POSITION = 0x03;
    uint8 constant SWAP_EXACT_IN_SINGLE = 0x06;
    uint8 constant SWAP_EXACT_OUT_SINGLE = 0x08;
    uint8 constant SETTLE_ALL = 0x0c;
    uint8 constant SETTLE_PAIR = 0x0d;
    uint8 constant TAKE_ALL = 0x0f;
    uint8 constant TAKE_PAIR = 0x11;
    bytes1 constant V4_SWAP = 0x10;

    // the two published layouts of the single-pool swap params (main added minHopPriceX36)
    struct InSingleV1 { PoolKey poolKey; bool zeroForOne; uint128 amountIn; uint128 amountOutMinimum; bytes hookData; }
    struct InSingleV2 { PoolKey poolKey; bool zeroForOne; uint128 amountIn; uint128 amountOutMinimum; uint256 minHopPriceX36; bytes hookData; }
    struct OutSingleV1 { PoolKey poolKey; bool zeroForOne; uint128 amountOut; uint128 amountInMaximum; bytes hookData; }
    struct OutSingleV2 { PoolKey poolKey; bool zeroForOne; uint128 amountOut; uint128 amountInMaximum; uint256 minHopPriceX36; bytes hookData; }

    // demo policy: Launch Guard 100 units for 15 minutes, then 5,000; 1 unit = 1 LAUNCH or 0.05 dUSD
    uint160 constant SQRT_PRICE_0_05 = 17715955711429571029610; // 0.05 dUSD per LAUNCH (18 / 6 decimals)
    uint128 constant LIQ = 1e16;                                 // ~44,700 LAUNCH + ~2,236 dUSD, full range

    TapeOutPolicyHook hook;
    DemoToken launch;
    DemoToken dusd;
    PoolKey key;
    bytes32 poolId;
    address cpu;
    uint256 circuitId;
    uint256 tokenId;
    uint256 t0Spent;
    uint256 t1Spent;
    // test_b01 finding: UR 0xDa00 accepts only v1; UR 2.1.1 / 2.1.2 accept only v2 (wrong layout -> empty revert)
    bool constant LAYOUT_V2 = true;
    address constant UR = UR_C;

    function onERC1155Received(address, address, uint256, uint256, bytes calldata) external pure returns (bytes4) {
        return this.onERC1155Received.selector;
    }
    function onERC721Received(address, address, uint256, bytes calldata) external pure returns (bytes4) {
        return this.onERC721Received.selector;
    }

    function setUp() public {
        vm.createSelectFork(vm.rpcUrl("xlayer"), vm.envOr("FORK_BLOCK", FORK_BLOCK));
        (bytes32 salt, address predicted) = HookAddress.mine();
        (bool ok,) = HookAddress.CREATE2_DEPLOYER.call(abi.encodePacked(salt, HookAddress.initCode()));
        require(ok && predicted.code.length > 0, "hook deploy");
        hook = TapeOutPolicyHook(predicted);

        // LAUNCH must sort below dUSD so that unit0 = 1 LAUNCH, unit1 = 0.05 dUSD and the price is 0.05
        dusd = new DemoToken("Demo Dollar", "dUSD", 6);
        for (uint256 i; i < 8; i++) {
            launch = new DemoToken("Demo Launch", "LAUNCH", 18);
            if (address(launch) < address(dusd)) break;
        }
        require(address(launch) < address(dusd), "token order");
        launch.mint(address(this), 10_000_000e18);
        dusd.mint(address(this), 10_000_000e6);

        // real TapeOut publication: own processor, gates, tape-out of the compiled Launch Guard
        address bem = IFactoryB(HookAddress.TAPEOUT_FACTORY).bem();
        deal(bem, address(this), 100e8);
        vm.deal(address(this), 10 ether);
        IERC20B(bem).approve(HookAddress.TAPEOUT_FACTORY, type(uint256).max);
        address transistors;
        (transistors, cpu) = IFactoryB(HookAddress.TAPEOUT_FACTORY).createCPU("ScopeB", "SCB", "scope b", 1_000_000, 1e4);
        IERC20B(bem).approve(transistors, type(uint256).max);
        (bytes memory nl, uint32 nIn) = C.launchGuard(100, 15, 5000);
        ITransistorsB(transistors).mint(0, nl.length / 7);
        circuitId = ICircuitsB(cpu).tapeout{value: ICircuitsB(cpu).TAPEOUT_FEE()}(nl, nIn, 1);

        key = PoolKey(Currency.wrap(address(launch)), Currency.wrap(address(dusd)), 3000, 60, IHooks(address(hook)));
        poolId = keccak256(abi.encode(key));
        hook.bindAndInitialize(key, SQRT_PRICE_0_05, cpu, circuitId, 1e18, 5e4);

        // Permit2 approvals for the OFFICIAL PositionManager and Universal Routers (exact flow a wallet performs)
        launch.approve(PERMIT2, type(uint256).max);
        dusd.approve(PERMIT2, type(uint256).max);
        address[4] memory spenders = [POSM, UR_A, UR_B, UR_C];
        for (uint256 i; i < 4; i++) {
            IPermit2(PERMIT2).approve(address(launch), spenders[i], type(uint160).max, uint48(block.timestamp + 1 days));
            IPermit2(PERMIT2).approve(address(dusd), spenders[i], type(uint160).max, uint48(block.timestamp + 1 days));
        }
        tokenId = _mint(LIQ, type(uint128).max, type(uint128).max, _dl());
    }

    // ====================================================================== encoders
    /// literal-only arithmetic is exact-rational in Solidity: divide a TYPED value so it truncates
    function _maxTick() internal view returns (int24) {
        int24 s = key.tickSpacing;
        return (int24(887272) / s) * s;
    }

    function _mint(uint128 liq, uint128 max0, uint128 max1, uint256 deadline) internal returns (uint256 id) {
        id = IPositionManagerX(POSM).nextTokenId();
        int24 maxTick = _maxTick();
        bytes[] memory p = new bytes[](2);
        p[0] = abi.encode(key, -maxTick, maxTick, uint256(liq), max0, max1, address(this), bytes(""));
        p[1] = abi.encode(key.currency0, key.currency1);
        uint256 b0 = launch.balanceOf(address(this));
        uint256 b1 = dusd.balanceOf(address(this));
        IPositionManagerX(POSM).modifyLiquidities(abi.encode(abi.encodePacked(MINT_POSITION, SETTLE_PAIR), p), deadline);
        t0Spent = b0 - launch.balanceOf(address(this));
        t1Spent = b1 - dusd.balanceOf(address(this));
    }

    function _swapInput(bool zeroForOne, uint128 amountIn, uint128 minOut, bool v2) internal view returns (bytes memory) {
        bytes[] memory p = new bytes[](3);
        p[0] = v2
            ? abi.encode(InSingleV2(key, zeroForOne, amountIn, minOut, 0, bytes("")))
            : abi.encode(InSingleV1(key, zeroForOne, amountIn, minOut, bytes("")));
        (Currency cin, Currency cout) = zeroForOne ? (key.currency0, key.currency1) : (key.currency1, key.currency0);
        p[1] = abi.encode(cin, uint256(amountIn));
        p[2] = abi.encode(cout, uint256(minOut));
        return abi.encode(abi.encodePacked(SWAP_EXACT_IN_SINGLE, SETTLE_ALL, TAKE_ALL), p);
    }

    function _swapOutputExact(bool zeroForOne, uint128 amountOut, uint128 maxIn, bool v2) internal view returns (bytes memory) {
        bytes[] memory p = new bytes[](3);
        p[0] = v2
            ? abi.encode(OutSingleV2(key, zeroForOne, amountOut, maxIn, 0, bytes("")))
            : abi.encode(OutSingleV1(key, zeroForOne, amountOut, maxIn, bytes("")));
        (Currency cin, Currency cout) = zeroForOne ? (key.currency0, key.currency1) : (key.currency1, key.currency0);
        p[1] = abi.encode(cin, uint256(maxIn));
        p[2] = abi.encode(cout, uint256(amountOut));
        return abi.encode(abi.encodePacked(SWAP_EXACT_OUT_SINGLE, SETTLE_ALL, TAKE_ALL), p);
    }

    function _exec(address router, bytes memory v4Input, uint256 deadline) internal returns (bool ok, bytes memory ret) {
        bytes[] memory inputs = new bytes[](1);
        inputs[0] = v4Input;
        (ok, ret) = router.call(abi.encodeCall(IUniversalRouterX.execute, (abi.encodePacked(V4_SWAP), inputs, deadline)));
    }

    /// deadline from the cheatcode clock: under via_ir, block.timestamp read before vm.warp can be reused after it
    function _dl() internal view returns (uint256) {
        return vm.getBlockTimestamp() + 60;
    }

    function _contains(bytes memory data, bytes4 sel) internal pure returns (bool) {
        if (data.length < 4) return false;
        for (uint256 i; i + 4 <= data.length; i++) {
            if (data[i] == sel[0] && data[i + 1] == sel[1] && data[i + 2] == sel[2] && data[i + 3] == sel[3]) return true;
        }
        return false;
    }

    function _bal() internal view returns (uint256, uint256) {
        return (launch.balanceOf(address(this)), dusd.balanceOf(address(this)));
    }

    // ====================================================================== tests
    /// Which param layout does each DEPLOYED Universal Router accept? (main added minHopPriceX36)
    function test_b01_routerParamLayoutPerDeployedRouter() public {
        address[3] memory rs = [UR_A, UR_B, UR_C];
        string[3] memory names = ["UR", "UR 2.1.1", "UR 2.1.2"];
        for (uint256 i; i < 3; i++) {
            for (uint256 v; v < 2; v++) {
                uint256 snap = vm.snapshotState();
                (uint256 a0, uint256 a1) = _bal();
                (bool ok, bytes memory ret) = _exec(rs[i], _swapInput(true, 50e18, 0, v == 1), _dl());
                (uint256 b0, uint256 b1) = _bal();
                console2.log(names[i], v == 1 ? "layout v2 (minHopPriceX36)" : "layout v1", ok ? "OK" : "REVERT");
                if (ok) console2.log("   spent LAUNCH / got dUSD (raw)", a0 - b0, b1 - a1);
                else console2.logBytes(ret);
                vm.revertToState(snap);
            }
        }
        // the router the app uses must accept the layout the app encodes
        (bool okSel,) = _exec(UR, _swapInput(true, 50e18, 0, LAYOUT_V2), _dl());
        assertTrue(okSel, "selected router rejects selected layout");
    }

    function test_b02_positionManagerMintedTheFullRangePosition() public view {
        assertEq(IPositionManagerX(POSM).poolManager(), HookAddress.POOL_MANAGER);
        assertEq(IPositionManagerX(POSM).permit2(), PERMIT2);
        assertEq(IPositionManagerX(POSM).ownerOf(tokenId), address(this), "position NFT owned by the LP (no custody)");
        assertEq(IPositionManagerX(POSM).getPositionLiquidity(tokenId), LIQ);
        assertEq(IStateViewX(STATE_VIEW).getLiquidity(poolId), LIQ);
        assertGt(t0Spent, 40_000e18);
        assertGt(t1Spent, 2_000e6);
        console2.log("deposited LAUNCH (raw)", t0Spent);
        console2.log("deposited dUSD   (raw)", t1Spent);
    }

    function test_b03_allowedSwapThenRejectedSwapLeavesBalancesUnchanged() public {
        (uint256 a0, uint256 a1) = _bal();
        (bool ok,) = _exec(UR, _swapInput(true, 50e18, 1, LAYOUT_V2), _dl());
        assertTrue(ok, "50 LAUNCH within the launch cap");
        (uint256 b0, uint256 b1) = _bal();
        assertEq(a0 - b0, 50e18);
        assertGt(b1, a1);
        // 500 LAUNCH at minute 0 exceeds 100 units: the HOOK rejects it inside the official router call
        (bool ok2, bytes memory ret) = _exec(UR, _swapInput(true, 500e18, 1, LAYOUT_V2), _dl());
        assertFalse(ok2);
        assertTrue(_contains(ret, TapeOutPolicyHook.SwapRejectedByPolicy.selector), "policy error surfaces through the router");
        (uint256 c0, uint256 c1) = _bal();
        assertEq(c0, b0, "LAUNCH unchanged after rejection");
        assertEq(c1, b1, "dUSD unchanged after rejection");
    }

    function test_b04_launchGuardBeforeAndAfterThreshold() public {
        (bool okEarly,) = _exec(UR, _swapInput(true, 101e18, 1, LAYOUT_V2), _dl());
        assertFalse(okEarly, "101 units at minute 0");
        (bool okEdge,) = _exec(UR, _swapInput(true, 100e18, 1, LAYOUT_V2), _dl());
        assertTrue(okEdge, "exactly 100 units at minute 0");
        vm.warp(vm.getBlockTimestamp() + 15 minutes);
        (bool okLate,) = _exec(UR, _swapInput(true, 500e18, 1, LAYOUT_V2), _dl());
        assertTrue(okLate, "500 units at minute 15");
        (bool okOver,) = _exec(UR, _swapInput(true, 5001e18, 1, LAYOUT_V2), _dl());
        assertFalse(okOver, "5,001 units after the window");
    }

    /// Decimals: dUSD has 6 decimals and unit1 = 0.05 dUSD. Selling dUSD exact-in measures dUSD units;
    /// exact-output selling LAUNCH measures the OUTPUT (dUSD) units.
    function test_b05_decimalsAndExactOutputMeasureTheSpecifiedToken() public {
        (bool okIn,) = _exec(UR, _swapInput(false, 5e6, 1, LAYOUT_V2), _dl()); // 5 dUSD = 100 units
        assertTrue(okIn, "5 dUSD in = 100 units");
        (bool okIn2,) = _exec(UR, _swapInput(false, 5_050_001, 1, LAYOUT_V2), _dl()); // 101.00002 -> 102 units (ceil)
        assertFalse(okIn2, "5.050001 dUSD in > 100 units");
        (bool okOut,) = _exec(UR, _swapOutputExact(true, 5e6, 1_000e18, LAYOUT_V2), _dl()); // receive exactly 5 dUSD
        assertTrue(okOut, "exact 5 dUSD out = 100 units");
        (bool okOut2, bytes memory ret) = _exec(UR, _swapOutputExact(true, 5_050_000, 1_000e18, LAYOUT_V2), _dl()); // 101 units
        assertFalse(okOut2, "exact 5.05 dUSD out = 101 units");
        assertTrue(_contains(ret, TapeOutPolicyHook.SwapRejectedByPolicy.selector));
    }

    function test_b06_quoterMatchesExecutionAndSurfacesPolicyRejection() public {
        (uint256 quoted,) = IV4QuoterX(QUOTER).quoteExactInputSingle(IV4QuoterX.QuoteExactSingleParams(key, true, 50e18, ""));
        (, uint256 a1) = _bal();
        (bool ok,) = _exec(UR, _swapInput(true, 50e18, uint128(quoted), LAYOUT_V2), _dl());
        assertTrue(ok);
        (, uint256 b1) = _bal();
        assertEq(b1 - a1, quoted, "quote == executed output");
        try IV4QuoterX(QUOTER).quoteExactInputSingle(IV4QuoterX.QuoteExactSingleParams(key, true, 500e18, "")) {
            fail();
        } catch (bytes memory err) {
            assertTrue(_contains(err, TapeOutPolicyHook.SwapRejectedByPolicy.selector), "quoter surfaces the policy error");
        }
    }

    function test_b07_slippageProtection() public {
        (uint256 quoted,) = IV4QuoterX(QUOTER).quoteExactInputSingle(IV4QuoterX.QuoteExactSingleParams(key, true, 50e18, ""));
        (uint256 a0, uint256 a1) = _bal();
        (bool ok, bytes memory ret) = _exec(UR, _swapInput(true, 50e18, uint128(quoted + 1), LAYOUT_V2), _dl());
        assertFalse(ok, "min out above the achievable amount");
        assertTrue(_contains(ret, bytes4(keccak256("V4TooLittleReceived(uint256,uint256)"))), "V4TooLittleReceived");
        (uint256 b0, uint256 b1) = _bal();
        assertEq(a0, b0);
        assertEq(a1, b1);
        // exact-output: max input below the required amount
        (uint256 needIn,) = IV4QuoterX(QUOTER).quoteExactOutputSingle(IV4QuoterX.QuoteExactSingleParams(key, true, 1e6, ""));
        (bool ok2, bytes memory ret2) = _exec(UR, _swapOutputExact(true, 1e6, uint128(needIn - 1), LAYOUT_V2), _dl());
        assertFalse(ok2);
        assertTrue(_contains(ret2, bytes4(keccak256("V4TooMuchRequested(uint256,uint256)"))), "V4TooMuchRequested");
    }

    function test_b08_deadlines() public {
        (bool ok, bytes memory ret) = _exec(UR, _swapInput(true, 50e18, 1, LAYOUT_V2), block.timestamp - 1);
        assertFalse(ok);
        assertTrue(_contains(ret, bytes4(keccak256("TransactionDeadlinePassed()"))), "router deadline");
        int24 maxTick = _maxTick();
        bytes[] memory p = new bytes[](2);
        p[0] = abi.encode(key, -maxTick, maxTick, uint256(1e12), type(uint128).max, type(uint128).max, address(this), bytes(""));
        p[1] = abi.encode(key.currency0, key.currency1);
        vm.expectRevert(abi.encodeWithSignature("DeadlinePassed(uint256)", block.timestamp - 1));
        IPositionManagerX(POSM).modifyLiquidities(abi.encode(abi.encodePacked(MINT_POSITION, SETTLE_PAIR), p), block.timestamp - 1);
    }

    function test_b09_mintSlippageCap() public {
        int24 maxTick = _maxTick();
        bytes[] memory p = new bytes[](2);
        p[0] = abi.encode(key, -maxTick, maxTick, uint256(LIQ), uint128(1e18), uint128(1e6), address(this), bytes(""));
        p[1] = abi.encode(key.currency0, key.currency1);
        (bool ok, bytes memory ret) = POSM.call(abi.encodeCall(IPositionManagerX.modifyLiquidities, (abi.encode(abi.encodePacked(MINT_POSITION, SETTLE_PAIR), p), _dl())));
        assertFalse(ok, "amount0Max/amount1Max enforced");
        assertTrue(_contains(ret, bytes4(keccak256("MaximumAmountExceeded(uint128,uint128)"))), "MaximumAmountExceeded");
    }

    function test_b10_removeLiquidityReturnsFunds() public {
        _exec(UR, _swapInput(true, 50e18, 1, LAYOUT_V2), _dl()); // accrue a fee
        (uint256 a0, uint256 a1) = _bal();
        bytes[] memory p = new bytes[](2);
        p[0] = abi.encode(tokenId, uint256(LIQ), uint128(0), uint128(0), bytes(""));
        p[1] = abi.encode(key.currency0, key.currency1, address(this));
        IPositionManagerX(POSM).modifyLiquidities(abi.encode(abi.encodePacked(DECREASE_LIQUIDITY, TAKE_PAIR), p), _dl());
        (uint256 b0, uint256 b1) = _bal();
        assertEq(IPositionManagerX(POSM).getPositionLiquidity(tokenId), 0);
        assertEq(IStateViewX(STATE_VIEW).getLiquidity(poolId), 0);
        // deposit +50 LAUNCH swapped in (incl. fee) minus dUSD paid out, less rounding of at most a few wei
        assertGe(b0 - a0 + 2, t0Spent + 50e18 - 1);
        assertGt(b1 - a1, 0);
        console2.log("returned LAUNCH (raw)", b0 - a0);
        console2.log("returned dUSD   (raw)", b1 - a1);
        // burn the empty NFT
        bytes[] memory q = new bytes[](2);
        q[0] = abi.encode(tokenId, uint128(0), uint128(0), bytes(""));
        q[1] = abi.encode(key.currency0, key.currency1, address(this));
        IPositionManagerX(POSM).modifyLiquidities(abi.encode(abi.encodePacked(BURN_POSITION, TAKE_PAIR), q), _dl());
        vm.expectRevert();
        IPositionManagerX(POSM).ownerOf(tokenId);
    }

    function test_b11_directInitializeStillBlockedForPeripheryPaths() public {
        // the hook rejects initialize from anyone but itself, including when a router/PositionManager would try
        PoolKey memory k2 = PoolKey(Currency.wrap(address(launch)), Currency.wrap(address(dusd)), 500, 10, IHooks(address(hook)));
        (bool ok, bytes memory ret) = HookAddress.POOL_MANAGER.call(
            abi.encodeWithSignature("initialize((address,address,uint24,int24,address),uint160)", k2, SQRT_PRICE_0_05)
        );
        assertFalse(ok);
        assertTrue(_contains(ret, TapeOutPolicyHook.InitializeOnlyThroughHook.selector), "InitializeOnlyThroughHook");
    }
}
