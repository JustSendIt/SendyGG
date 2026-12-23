// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {Test} from "forge-std/Test.sol";
import {Vm} from "forge-std/Vm.sol";

import {Send, SendArgs, FunctionNotFound, OwnerIsZeroAddress} from "../contracts/Send.sol";
import {IDiamond} from "../contracts/interfaces/IDiamond.sol";
import {IDiamondCut} from "../contracts/interfaces/IDiamondCut.sol";
import {IDiamondLoupe} from "../contracts/interfaces/IDiamondLoupe.sol";
import {IERC165} from "../contracts/interfaces/IERC165.sol";
import {IERC173} from "../contracts/interfaces/IERC173.sol";
import {IERC173TwoStep} from "../contracts/interfaces/IERC173TwoStep.sol";
import {DiamondCutFacet} from "../contracts/facets/DiamondCutFacet.sol";
import {DiamondLoupeFacet} from "../contracts/facets/DiamondLoupeFacet.sol";
import {OwnershipFacet} from "../contracts/facets/OwnershipFacet.sol";
import {DiamondInit} from "../contracts/upgradeInitializers/DiamondInit.sol";
import {
    DiamondMultiInit,
    InitializerCountMismatch,
    ZeroInitializer
} from "../contracts/upgradeInitializers/DiamondMultiInit.sol";
import {
    ExampleFacetA,
    ExampleFacetB,
    ExampleInit,
    PayableInit,
    RevertingInit,
    ObservingInit
} from "../contracts/mocks/ExampleFacets.sol";
import {ImmutableSend} from "../contracts/mocks/ImmutableSend.sol";
import {
    NotContractOwner,
    NotPendingOwner,
    NoSelectorsProvidedForFacetForCut,
    CannotAddSelectorsToZeroAddress,
    NoBytecodeAtAddress,
    CannotAddFunctionToDiamondThatAlreadyExists,
    CannotReplaceFunctionsFromFacetWithZeroAddress,
    CannotReplaceFunctionWithTheSameFunctionFromTheSameFacet,
    CannotReplaceFunctionThatDoesNotExists,
    RemoveFacetAddressMustBeZeroAddress,
    CannotRemoveFunctionThatDoesNotExist,
    CannotReplaceImmutableFunction,
    CannotRemoveImmutableFunction,
    CannotRegisterDiamondAsFacet,
    InitializationFunctionReverted,
    NotDelegatecalled
} from "../contracts/libraries/LibDiamond.sol";

/// @dev A selector the diamond does not know about.
interface INotThere {
    function notThere() external;
}

contract SendTest is Test {
    DiamondCutFacet internal cutFacet;
    DiamondLoupeFacet internal loupeFacet;
    OwnershipFacet internal ownershipFacet;
    DiamondInit internal diamondInit;
    ExampleFacetA internal facetA;
    ExampleFacetB internal facetB;

    Send internal send;
    // The diamond seen through each facet's interface.
    IDiamondCut internal cut;
    IDiamondLoupe internal loupe;
    IERC165 internal erc165;
    IERC173TwoStep internal ownable;
    ExampleFacetA internal exampleA;

    address internal owner;
    address internal stranger;

    IDiamond.FacetCutAction internal constant ADD = IDiamond.FacetCutAction.Add;
    IDiamond.FacetCutAction internal constant REPLACE = IDiamond.FacetCutAction.Replace;
    IDiamond.FacetCutAction internal constant REMOVE = IDiamond.FacetCutAction.Remove;

    bytes32 internal constant DIAMOND_CUT_TOPIC = keccak256("DiamondCut((address,uint8,bytes4[])[],address,bytes)");
    bytes32 internal constant OBSERVED_TOPIC = keccak256("Observed(bytes4,address)");

    // Redeclared so vm.expectEmit can compare against them.
    event DiamondCut(IDiamond.FacetCut[] _diamondCut, address _init, bytes _calldata);
    event OwnershipTransferred(address indexed previousOwner, address indexed newOwner);
    event OwnershipTransferStarted(address indexed previousOwner, address indexed newOwner);
    event ValueSet(uint256 value);

    function setUp() public {
        owner = address(this);
        stranger = makeAddr("stranger");

        cutFacet = new DiamondCutFacet();
        loupeFacet = new DiamondLoupeFacet();
        ownershipFacet = new OwnershipFacet();
        diamondInit = new DiamondInit();
        facetA = new ExampleFacetA();
        facetB = new ExampleFacetB();

        send = new Send(
            baseCuts(),
            SendArgs({owner: owner, init: address(diamondInit), initCalldata: abi.encodeCall(DiamondInit.init, ())})
        );

        cut = IDiamondCut(address(send));
        loupe = IDiamondLoupe(address(send));
        erc165 = IERC165(address(send));
        ownable = IERC173TwoStep(address(send));
        exampleA = ExampleFacetA(address(send));
    }

    // ------------------------------------------------------------------
    // helpers
    // ------------------------------------------------------------------

    function cutSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](1);
        s[0] = IDiamondCut.diamondCut.selector;
    }

    function loupeSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](5);
        s[0] = IDiamondLoupe.facets.selector;
        s[1] = IDiamondLoupe.facetFunctionSelectors.selector;
        s[2] = IDiamondLoupe.facetAddresses.selector;
        s[3] = IDiamondLoupe.facetAddress.selector;
        s[4] = IERC165.supportsInterface.selector;
    }

    function ownershipSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](5);
        s[0] = IERC173.owner.selector;
        s[1] = IERC173.transferOwnership.selector;
        s[2] = IERC173TwoStep.pendingOwner.selector;
        s[3] = IERC173TwoStep.acceptOwnership.selector;
        s[4] = IERC173TwoStep.renounceOwnership.selector;
    }

    function facetASelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](9);
        s[0] = ExampleFacetA.setValue.selector;
        s[1] = ExampleFacetA.getValue.selector;
        s[2] = ExampleFacetA.version.selector;
        s[3] = ExampleFacetA.whoAmI.selector;
        s[4] = ExampleFacetA.whoSent.selector;
        s[5] = ExampleFacetA.pay.selector;
        s[6] = ExampleFacetA.revertWith.selector;
        s[7] = ExampleFacetA.func1.selector;
        s[8] = ExampleFacetA.func2.selector;
    }

    function facetBSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](2);
        s[0] = ExampleFacetB.funcB1.selector;
        s[1] = ExampleFacetB.funcB2.selector;
    }

    function one(bytes4 a) internal pure returns (bytes4[] memory s) {
        s = new bytes4[](1);
        s[0] = a;
    }

    function two(bytes4 a, bytes4 b) internal pure returns (bytes4[] memory s) {
        s = new bytes4[](2);
        s[0] = a;
        s[1] = b;
    }

    function baseCuts() internal view returns (IDiamond.FacetCut[] memory cuts) {
        cuts = new IDiamond.FacetCut[](3);
        cuts[0] = IDiamond.FacetCut(address(cutFacet), ADD, cutSelectors());
        cuts[1] = IDiamond.FacetCut(address(loupeFacet), ADD, loupeSelectors());
        cuts[2] = IDiamond.FacetCut(address(ownershipFacet), ADD, ownershipSelectors());
    }

    function singleCut(address facet, IDiamond.FacetCutAction action, bytes4[] memory selectors)
        internal
        pure
        returns (IDiamond.FacetCut[] memory cuts)
    {
        cuts = new IDiamond.FacetCut[](1);
        cuts[0] = IDiamond.FacetCut(facet, action, selectors);
    }

    function addFacetA() internal {
        cut.diamondCut(singleCut(address(facetA), ADD, facetASelectors()), address(0), "");
    }

    function assertSelectorsEq(bytes4[] memory a, bytes4[] memory b, string memory err) internal pure {
        assertEq(a.length, b.length, err);
        for (uint256 i; i < a.length; i++) {
            assertEq(bytes32(a[i]), bytes32(b[i]), err);
        }
    }

    uint256 internal constant DS = uint256(keccak256("diamond.standard.diamond.storage"));

    /// @dev selectorToFacetAndPosition[sel].functionSelectorPosition, read from the raw slot.
    function rawSelectorPosition(address diamond, bytes4 sel) internal view returns (uint256) {
        return uint256(vm.load(diamond, keccak256(abi.encode(bytes32(sel), DS)))) >> 160;
    }

    /// @dev facetFunctionSelectors[facet].facetAddressPosition, read from the raw slot.
    function rawFacetPosition(address diamond, address facet) internal view returns (uint256) {
        bytes32 entry = keccak256(abi.encode(facet, DS + 1));
        return uint256(vm.load(diamond, bytes32(uint256(entry) + 1)));
    }

    /// @dev The four loupe views must always agree with each other, and the two
    ///      position fields the swap-and-pop bookkeeping relies on (which the
    ///      loupe does not expose) must match the arrays.
    function assertLoupeConsistent() internal view {
        assertLoupeConsistentFor(loupe);
    }

    function assertLoupeConsistentFor(IDiamondLoupe l) internal view {
        IDiamondLoupe.Facet[] memory fs = l.facets();
        address[] memory addrs = l.facetAddresses();
        assertEq(fs.length, addrs.length, "facets()/facetAddresses() length");
        for (uint256 i; i < fs.length; i++) {
            assertEq(fs[i].facetAddress, addrs[i], "facet order");
            assertTrue(addrs[i] != address(0), "zero facet address listed");
            assertEq(rawFacetPosition(address(l), addrs[i]), i, "raw facetAddressPosition");
            bytes4[] memory sels = l.facetFunctionSelectors(addrs[i]);
            assertSelectorsEq(sels, fs[i].functionSelectors, "facets() vs facetFunctionSelectors()");
            assertGt(sels.length, 0, "facet listed with no selectors");
            for (uint256 j; j < sels.length; j++) {
                assertEq(l.facetAddress(sels[j]), addrs[i], "facetAddress(selector)");
                assertEq(rawSelectorPosition(address(l), sels[j]), j, "raw functionSelectorPosition");
                for (uint256 k; k < j; k++) {
                    assertTrue(sels[k] != sels[j], "duplicate selector in facet");
                }
            }
            for (uint256 k; k < i; k++) {
                assertTrue(addrs[k] != addrs[i], "duplicate facet address");
            }
        }
    }

    // ------------------------------------------------------------------
    // deployment
    // ------------------------------------------------------------------

    function test_DeployRegistersTheThreeStandardFacets() public view {
        address[] memory addrs = loupe.facetAddresses();
        assertEq(addrs.length, 3);
        assertEq(addrs[0], address(cutFacet));
        assertEq(addrs[1], address(loupeFacet));
        assertEq(addrs[2], address(ownershipFacet));

        assertSelectorsEq(loupe.facetFunctionSelectors(address(cutFacet)), cutSelectors(), "cut selectors");
        assertSelectorsEq(loupe.facetFunctionSelectors(address(loupeFacet)), loupeSelectors(), "loupe selectors");
        assertSelectorsEq(
            loupe.facetFunctionSelectors(address(ownershipFacet)), ownershipSelectors(), "ownership selectors"
        );

        IDiamondLoupe.Facet[] memory fs = loupe.facets();
        assertEq(fs.length, 3);
        assertEq(fs[1].facetAddress, address(loupeFacet));
        assertSelectorsEq(fs[1].functionSelectors, loupeSelectors(), "facets()[1]");
        assertLoupeConsistent();
    }

    function test_DeployRoutesEverySelectorToItsFacet() public view {
        assertEq(loupe.facetAddress(IDiamondCut.diamondCut.selector), address(cutFacet));
        bytes4[] memory ls = loupeSelectors();
        for (uint256 i; i < ls.length; i++) {
            assertEq(loupe.facetAddress(ls[i]), address(loupeFacet));
        }
        assertEq(loupe.facetAddress(IERC173.owner.selector), address(ownershipFacet));
        assertEq(loupe.facetAddress(IERC173.transferOwnership.selector), address(ownershipFacet));
        assertEq(loupe.facetAddress(INotThere.notThere.selector), address(0));
        assertEq(loupe.facetFunctionSelectors(stranger).length, 0);
    }

    function test_DeploySetsTheOwner() public view {
        assertEq(ownable.owner(), owner);
    }

    function test_SupportsInterfaceForTheStandardSet() public view {
        assertTrue(erc165.supportsInterface(type(IERC165).interfaceId));
        assertTrue(erc165.supportsInterface(type(IDiamondCut).interfaceId));
        assertTrue(erc165.supportsInterface(type(IDiamondLoupe).interfaceId));
        assertTrue(erc165.supportsInterface(type(IERC173).interfaceId));
        assertFalse(erc165.supportsInterface(0xffffffff));
        assertFalse(erc165.supportsInterface(0x12345678));
    }

    function test_InterfaceIdsMatchTheStandards() public pure {
        assertEq(bytes32(type(IERC165).interfaceId), bytes32(bytes4(0x01ffc9a7)));
        assertEq(bytes32(type(IDiamondCut).interfaceId), bytes32(bytes4(0x1f931c1c)));
        assertEq(bytes32(type(IDiamondLoupe).interfaceId), bytes32(bytes4(0x48e2b093)));
        assertEq(bytes32(type(IERC173).interfaceId), bytes32(bytes4(0x7f5828d0)));
    }

    function test_DeployEmitsOwnershipTransferredAndDiamondCut() public {
        IDiamond.FacetCut[] memory cuts = baseCuts();
        bytes memory initData = abi.encodeCall(DiamondInit.init, ());

        vm.expectEmit(true, true, true, true);
        emit OwnershipTransferred(address(0), owner);
        vm.expectEmit(true, true, true, true);
        emit DiamondCut(cuts, address(diamondInit), initData);
        new Send(cuts, SendArgs(owner, address(diamondInit), initData));
    }

    function test_DeployWithoutInitIsAllowed() public {
        Send bare = new Send(baseCuts(), SendArgs(owner, address(0), ""));
        assertEq(IDiamondLoupe(address(bare)).facetAddresses().length, 3);
        // no init ran: the standard ids are derived from the registered selectors,
        // so they are still reported; only ids an initialiser registers are missing
        assertTrue(IERC165(address(bare)).supportsInterface(type(IERC165).interfaceId));
        assertTrue(IERC165(address(bare)).supportsInterface(type(IDiamondLoupe).interfaceId));
        assertTrue(IERC165(address(bare)).supportsInterface(type(IDiamondCut).interfaceId));
        assertTrue(IERC165(address(bare)).supportsInterface(type(IERC173).interfaceId));
        assertFalse(IERC165(address(bare)).supportsInterface(0x12345678));
    }

    function test_DeployWithRevertingInitAbortsDeployment() public {
        RevertingInit bad = new RevertingInit();
        vm.expectRevert(bytes("init failed"));
        new Send(baseCuts(), SendArgs(owner, address(bad), abi.encodeCall(RevertingInit.fail, ())));
    }

    function test_ConstructorDoesNotEnforceTheStandardFacets() public {
        // ERC-2535 requires every diamond to implement the loupe. The
        // constructor does not check for it (that is what lets an owner build
        // an immutable diamond from any facet set), so the deployment module
        // and its test are what guarantee the standard facets are present.
        // A diamond with no functions at all can never be changed again.
        IDiamond.FacetCut[] memory none;
        Send empty = new Send(none, SendArgs(owner, address(0), ""));
        vm.expectRevert(abi.encodeWithSelector(FunctionNotFound.selector, IDiamondLoupe.facets.selector));
        IDiamondLoupe(address(empty)).facets();
    }

    // ------------------------------------------------------------------
    // fallback / receive
    // ------------------------------------------------------------------

    function test_UnknownSelectorRevertsWithFunctionNotFound() public {
        vm.expectRevert(abi.encodeWithSelector(FunctionNotFound.selector, INotThere.notThere.selector));
        INotThere(address(send)).notThere();
    }

    function test_ReceiveAcceptsPlainEther() public {
        vm.deal(stranger, 1 ether);
        vm.prank(stranger);
        (bool ok,) = address(send).call{value: 1 ether}("");
        assertTrue(ok);
        assertEq(address(send).balance, 1 ether);
    }

    function test_FacetRunsInTheDiamondsContext() public {
        addFacetA();
        // storage: written in the diamond, not in the facet
        exampleA.setValue(42);
        assertEq(exampleA.getValue(), 42);
        assertEq(facetA.getValue(), 0);
        // address(this) is the diamond
        assertEq(exampleA.whoAmI(), address(send));
        // msg.sender is preserved
        vm.prank(stranger);
        assertEq(exampleA.whoSent(), stranger);
        // msg.value is preserved and the ETH lands in the diamond
        vm.deal(address(this), 1 ether);
        assertEq(exampleA.pay{value: 1 ether}(), 1 ether);
        assertEq(address(send).balance, 1 ether);
        assertEq(address(facetA).balance, 0);
    }

    function test_FacetEventsAndRevertsBubbleThroughTheFallback() public {
        addFacetA();
        vm.expectEmit(true, true, true, true, address(send));
        emit ValueSet(7);
        exampleA.setValue(7);

        vm.expectRevert(bytes("boom"));
        exampleA.revertWith("boom");
    }

    // ------------------------------------------------------------------
    // ownership
    // ------------------------------------------------------------------

    function test_TransferOwnershipOnlyNominates() public {
        vm.recordLogs();
        ownable.transferOwnership(stranger);
        Vm.Log[] memory logs = vm.getRecordedLogs();

        // one OwnershipTransferStarted and no OwnershipTransferred: nothing has moved yet
        assertEq(logs.length, 1, "one event");
        assertEq(logs[0].emitter, address(send));
        assertEq(logs[0].topics[0], IERC173TwoStep.OwnershipTransferStarted.selector);
        assertEq(address(uint160(uint256(logs[0].topics[1]))), owner, "previous owner");
        assertEq(address(uint160(uint256(logs[0].topics[2]))), stranger, "nominee");

        assertEq(ownable.owner(), owner, "owner() unchanged until accepted");
        assertEq(ownable.pendingOwner(), stranger);

        // the owner keeps the cut key while the nomination is pending ...
        cut.diamondCut(singleCut(address(facetA), ADD, one(ExampleFacetA.version.selector)), address(0), "");
        // ... and the nominee has no rights yet: no cut, no nominating
        vm.prank(stranger);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, stranger, owner));
        cut.diamondCut(singleCut(address(facetA), ADD, one(ExampleFacetA.getValue.selector)), address(0), "");
        vm.prank(stranger);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, stranger, owner));
        ownable.transferOwnership(stranger);
    }

    function test_AcceptOwnershipCompletesTheTransfer() public {
        ownable.transferOwnership(stranger);

        vm.expectEmit(true, true, true, true, address(send));
        emit OwnershipTransferred(owner, stranger);
        vm.prank(stranger);
        ownable.acceptOwnership();
        assertEq(ownable.owner(), stranger);
        assertEq(ownable.pendingOwner(), address(0), "nomination used up");

        // the old owner can no longer cut or nominate ...
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, owner, stranger));
        cut.diamondCut(singleCut(address(facetA), ADD, facetASelectors()), address(0), "");
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, owner, stranger));
        ownable.transferOwnership(owner);

        // ... but the new owner can
        vm.prank(stranger);
        cut.diamondCut(singleCut(address(facetA), ADD, facetASelectors()), address(0), "");
        assertEq(loupe.facetAddress(ExampleFacetA.version.selector), address(facetA));

        // and the nomination cannot be replayed
        vm.prank(stranger);
        vm.expectRevert(abi.encodeWithSelector(NotPendingOwner.selector, stranger, address(0)));
        ownable.acceptOwnership();
    }

    function test_OnlyThePendingOwnerCanAccept() public {
        address other = makeAddr("other");
        ownable.transferOwnership(stranger);

        vm.prank(other);
        vm.expectRevert(abi.encodeWithSelector(NotPendingOwner.selector, other, stranger));
        ownable.acceptOwnership();
        // not even the current owner can accept on the nominee's behalf
        vm.expectRevert(abi.encodeWithSelector(NotPendingOwner.selector, owner, stranger));
        ownable.acceptOwnership();

        assertEq(ownable.owner(), owner);
        assertEq(ownable.pendingOwner(), stranger);
    }

    function test_AcceptWithoutANominationReverts() public {
        vm.prank(stranger);
        vm.expectRevert(abi.encodeWithSelector(NotPendingOwner.selector, stranger, address(0)));
        ownable.acceptOwnership();
        assertEq(ownable.owner(), owner);
    }

    function test_RenominatingReplacesThePendingOwner() public {
        address other = makeAddr("other");
        ownable.transferOwnership(stranger);

        vm.expectEmit(true, true, true, true, address(send));
        emit OwnershipTransferStarted(owner, other);
        ownable.transferOwnership(other);
        assertEq(ownable.pendingOwner(), other);

        vm.prank(stranger);
        vm.expectRevert(abi.encodeWithSelector(NotPendingOwner.selector, stranger, other));
        ownable.acceptOwnership();

        vm.prank(other);
        ownable.acceptOwnership();
        assertEq(ownable.owner(), other);
    }

    function test_TransferOwnershipToZeroCancelsTheNomination() public {
        ownable.transferOwnership(stranger);

        vm.expectEmit(true, true, true, true, address(send));
        emit OwnershipTransferStarted(owner, address(0));
        ownable.transferOwnership(address(0));

        // cancelled, not renounced: the owner is still in charge
        assertEq(ownable.pendingOwner(), address(0));
        assertEq(ownable.owner(), owner);
        cut.diamondCut(singleCut(address(facetA), ADD, facetASelectors()), address(0), "");

        vm.prank(stranger);
        vm.expectRevert(abi.encodeWithSelector(NotPendingOwner.selector, stranger, address(0)));
        ownable.acceptOwnership();
    }

    function test_TransferOwnershipOnlyByOwner() public {
        vm.prank(stranger);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, stranger, owner));
        ownable.transferOwnership(stranger);
        assertEq(ownable.owner(), owner);
        assertEq(ownable.pendingOwner(), address(0));
    }

    function test_RenounceOwnershipFreezesTheDiamond() public {
        // a pending nomination must not survive the renounce, or the nominee could revive ownership
        ownable.transferOwnership(stranger);

        vm.expectEmit(true, true, true, true, address(send));
        emit OwnershipTransferred(owner, address(0));
        ownable.renounceOwnership();
        assertEq(ownable.owner(), address(0));
        assertEq(ownable.pendingOwner(), address(0));

        vm.prank(stranger);
        vm.expectRevert(abi.encodeWithSelector(NotPendingOwner.selector, stranger, address(0)));
        ownable.acceptOwnership();
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, owner, address(0)));
        cut.diamondCut(singleCut(address(facetA), ADD, facetASelectors()), address(0), "");
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, owner, address(0)));
        ownable.transferOwnership(owner);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, owner, address(0)));
        ownable.renounceOwnership();
    }

    function test_RenounceOwnershipOnlyByOwner() public {
        vm.prank(stranger);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, stranger, owner));
        ownable.renounceOwnership();
        assertEq(ownable.owner(), owner);
    }

    function test_TwoStepKeepsERC173() public view {
        // owner() and the ERC-165 id are the same as single-step ERC-173
        assertTrue(erc165.supportsInterface(type(IERC173).interfaceId));
        assertEq(
            bytes32(type(IERC173).interfaceId),
            bytes32(IERC173.owner.selector ^ IERC173.transferOwnership.selector),
            "id covers owner + transferOwnership only"
        );
        assertEq(IERC173(address(send)).owner(), owner);
    }

    function testFuzz_OnlyTheNomineeCanAccept(address nominee, address caller) public {
        vm.assume(nominee != address(0) && caller != nominee);
        ownable.transferOwnership(nominee);

        vm.prank(caller);
        vm.expectRevert(abi.encodeWithSelector(NotPendingOwner.selector, caller, nominee));
        ownable.acceptOwnership();
        assertEq(ownable.owner(), owner);

        vm.prank(nominee);
        ownable.acceptOwnership();
        assertEq(ownable.owner(), nominee);
        assertEq(ownable.pendingOwner(), address(0));
    }

    // ------------------------------------------------------------------
    // diamondCut: access + atomicity
    // ------------------------------------------------------------------

    function test_CutOnlyByOwner() public {
        vm.prank(stranger);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, stranger, owner));
        cut.diamondCut(singleCut(address(facetA), ADD, facetASelectors()), address(0), "");
        assertEq(loupe.facetAddresses().length, 3);
    }

    function test_CutIsAtomic() public {
        IDiamond.FacetCut[] memory cuts = new IDiamond.FacetCut[](2);
        cuts[0] = IDiamond.FacetCut(address(facetA), ADD, facetASelectors());
        cuts[1] = IDiamond.FacetCut(address(facetB), ADD, one(IERC173.owner.selector)); // already exists
        vm.expectRevert(
            abi.encodeWithSelector(CannotAddFunctionToDiamondThatAlreadyExists.selector, IERC173.owner.selector)
        );
        cut.diamondCut(cuts, address(0), "");
        // nothing from the first cut survived
        assertEq(loupe.facetAddresses().length, 3);
        assertEq(loupe.facetAddress(ExampleFacetA.version.selector), address(0));
    }

    function test_CutWithEmptySelectorListReverts() public {
        bytes4[] memory none;
        vm.expectRevert(abi.encodeWithSelector(NoSelectorsProvidedForFacetForCut.selector, address(facetA)));
        cut.diamondCut(singleCut(address(facetA), ADD, none), address(0), "");
    }

    function test_ReplaceWithEmptySelectorListReverts() public {
        bytes4[] memory none;
        vm.expectRevert(abi.encodeWithSelector(NoSelectorsProvidedForFacetForCut.selector, address(facetB)));
        cut.diamondCut(singleCut(address(facetB), REPLACE, none), address(0), "");
    }

    function test_RemoveWithEmptySelectorListReverts() public {
        bytes4[] memory none;
        vm.expectRevert(abi.encodeWithSelector(NoSelectorsProvidedForFacetForCut.selector, address(0)));
        cut.diamondCut(singleCut(address(0), REMOVE, none), address(0), "");
    }

    function test_ConstructorRejectsAZeroOwner() public {
        vm.expectRevert(OwnerIsZeroAddress.selector);
        new Send(baseCuts(), SendArgs(address(0), address(0), ""));
    }

    function test_InitCanBeTheDiamondItselfOnlyAfterDeployment() public {
        // after deployment: _init == diamond runs _calldata through the fallback into a facet
        addFacetA();
        IDiamond.FacetCut[] memory none;
        cut.diamondCut(none, address(send), abi.encodeCall(ExampleFacetA.setValue, (5)));
        assertEq(exampleA.getValue(), 5);

        // during construction the diamond has no code yet, so it cannot be the init
        address predicted = vm.computeCreateAddress(address(this), vm.getNonce(address(this)));
        vm.expectRevert(
            abi.encodeWithSelector(
                NoBytecodeAtAddress.selector, predicted, string("LibDiamondCut: _init address has no code")
            )
        );
        new Send(baseCuts(), SendArgs(owner, predicted, abi.encodeCall(DiamondInit.init, ())));
    }

    function test_DiamondInitRefusesDirectCalls() public {
        vm.deal(address(this), 1 ether);
        vm.expectRevert(NotDelegatecalled.selector);
        diamondInit.init();
        vm.expectRevert(NotDelegatecalled.selector);
        diamondInit.init{value: 1 wei}();
        assertEq(address(diamondInit).balance, 0);
    }

    function test_CutWithNoCutsAndNoInitEmitsEvent() public {
        IDiamond.FacetCut[] memory none;
        vm.expectEmit(true, true, true, true, address(send));
        emit DiamondCut(none, address(0), "");
        cut.diamondCut(none, address(0), "");
        assertLoupeConsistent();
    }

    // ------------------------------------------------------------------
    // diamondCut: Add
    // ------------------------------------------------------------------

    function test_AddFacet() public {
        IDiamond.FacetCut[] memory cuts = singleCut(address(facetA), ADD, facetASelectors());
        vm.expectEmit(true, true, true, true, address(send));
        emit DiamondCut(cuts, address(0), "");
        cut.diamondCut(cuts, address(0), "");

        address[] memory addrs = loupe.facetAddresses();
        assertEq(addrs.length, 4);
        assertEq(addrs[3], address(facetA));
        assertSelectorsEq(loupe.facetFunctionSelectors(address(facetA)), facetASelectors(), "facetA selectors");
        assertEq(exampleA.version(), 1);
        assertEq(exampleA.func1(), 1);
        assertEq(exampleA.func2(), 2);
        assertLoupeConsistent();
    }

    function test_AddMoreSelectorsToAnExistingFacet() public {
        cut.diamondCut(singleCut(address(facetA), ADD, one(ExampleFacetA.func1.selector)), address(0), "");
        assertEq(loupe.facetAddresses().length, 4);
        cut.diamondCut(
            singleCut(address(facetA), ADD, two(ExampleFacetA.func2.selector, ExampleFacetA.version.selector)),
            address(0),
            ""
        );
        assertEq(loupe.facetAddresses().length, 4, "facet must not be listed twice");
        assertEq(loupe.facetFunctionSelectors(address(facetA)).length, 3);
        assertEq(exampleA.version(), 1);
        assertLoupeConsistent();
    }

    function test_AddExistingSelectorReverts() public {
        vm.expectRevert(
            abi.encodeWithSelector(CannotAddFunctionToDiamondThatAlreadyExists.selector, IERC173.owner.selector)
        );
        cut.diamondCut(singleCut(address(facetA), ADD, one(IERC173.owner.selector)), address(0), "");
    }

    function test_AddSameSelectorTwiceInOneCutReverts() public {
        vm.expectRevert(
            abi.encodeWithSelector(
                CannotAddFunctionToDiamondThatAlreadyExists.selector, ExampleFacetA.version.selector
            )
        );
        cut.diamondCut(
            singleCut(address(facetA), ADD, two(ExampleFacetA.version.selector, ExampleFacetA.version.selector)),
            address(0),
            ""
        );
    }

    function test_AddToZeroAddressReverts() public {
        bytes4[] memory s = facetASelectors();
        vm.expectRevert(abi.encodeWithSelector(CannotAddSelectorsToZeroAddress.selector, s));
        cut.diamondCut(singleCut(address(0), ADD, s), address(0), "");
    }

    function test_AddFacetWithoutCodeReverts() public {
        vm.expectRevert(
            abi.encodeWithSelector(
                NoBytecodeAtAddress.selector, stranger, string("LibDiamondCut: Add facet has no code")
            )
        );
        cut.diamondCut(singleCut(stranger, ADD, facetASelectors()), address(0), "");
    }

    // ------------------------------------------------------------------
    // diamondCut: Replace
    // ------------------------------------------------------------------

    function test_ReplaceFunction() public {
        addFacetA();
        exampleA.setValue(5);

        IDiamond.FacetCut[] memory cuts = singleCut(address(facetB), REPLACE, one(ExampleFacetA.version.selector));
        vm.expectEmit(true, true, true, true, address(send));
        emit DiamondCut(cuts, address(0), "");
        cut.diamondCut(cuts, address(0), "");

        assertEq(exampleA.version(), 2, "routed to facetB");
        assertEq(loupe.facetAddress(ExampleFacetA.version.selector), address(facetB));
        assertEq(loupe.facetAddresses().length, 5);
        assertEq(loupe.facetFunctionSelectors(address(facetA)).length, facetASelectors().length - 1);
        assertEq(loupe.facetFunctionSelectors(address(facetB)).length, 1);
        // storage is untouched by the swap
        assertEq(exampleA.getValue(), 5);
        assertLoupeConsistent();
    }

    function test_ReplaceLastSelectorOfAFacetDropsThatFacet() public {
        cut.diamondCut(singleCut(address(facetA), ADD, one(ExampleFacetA.version.selector)), address(0), "");
        assertEq(loupe.facetAddresses().length, 4);
        cut.diamondCut(singleCut(address(facetB), REPLACE, one(ExampleFacetA.version.selector)), address(0), "");
        address[] memory addrs = loupe.facetAddresses();
        assertEq(addrs.length, 4, "facetA out, facetB in");
        assertEq(addrs[3], address(facetB));
        assertEq(loupe.facetFunctionSelectors(address(facetA)).length, 0);
        assertEq(exampleA.version(), 2);
        assertLoupeConsistent();
    }

    function test_ReplaceWithTheSameFacetReverts() public {
        addFacetA();
        vm.expectRevert(
            abi.encodeWithSelector(
                CannotReplaceFunctionWithTheSameFunctionFromTheSameFacet.selector, ExampleFacetA.version.selector
            )
        );
        cut.diamondCut(singleCut(address(facetA), REPLACE, one(ExampleFacetA.version.selector)), address(0), "");
    }

    function test_ReplaceNonexistentFunctionReverts() public {
        vm.expectRevert(
            abi.encodeWithSelector(CannotReplaceFunctionThatDoesNotExists.selector, ExampleFacetA.version.selector)
        );
        cut.diamondCut(singleCut(address(facetB), REPLACE, one(ExampleFacetA.version.selector)), address(0), "");
    }

    function test_ReplaceToZeroAddressReverts() public {
        addFacetA();
        bytes4[] memory s = one(ExampleFacetA.version.selector);
        vm.expectRevert(abi.encodeWithSelector(CannotReplaceFunctionsFromFacetWithZeroAddress.selector, s));
        cut.diamondCut(singleCut(address(0), REPLACE, s), address(0), "");
    }

    function test_ReplaceWithFacetWithoutCodeReverts() public {
        addFacetA();
        vm.expectRevert(
            abi.encodeWithSelector(
                NoBytecodeAtAddress.selector, stranger, string("LibDiamondCut: Replace facet has no code")
            )
        );
        cut.diamondCut(singleCut(stranger, REPLACE, one(ExampleFacetA.version.selector)), address(0), "");
    }

    function test_ReplaceDiamondCutItself() public {
        DiamondCutFacet newCutFacet = new DiamondCutFacet();
        cut.diamondCut(singleCut(address(newCutFacet), REPLACE, cutSelectors()), address(0), "");
        assertEq(loupe.facetAddress(IDiamondCut.diamondCut.selector), address(newCutFacet));
        assertEq(loupe.facetFunctionSelectors(address(cutFacet)).length, 0);
        // the new cut facet works
        addFacetA();
        assertEq(exampleA.version(), 1);
        assertLoupeConsistent();
    }

    // ------------------------------------------------------------------
    // diamondCut: Remove
    // ------------------------------------------------------------------

    function test_RemoveFunctions() public {
        addFacetA();
        IDiamond.FacetCut[] memory cuts =
            singleCut(address(0), REMOVE, two(ExampleFacetA.func1.selector, ExampleFacetA.setValue.selector));
        vm.expectEmit(true, true, true, true, address(send));
        emit DiamondCut(cuts, address(0), "");
        cut.diamondCut(cuts, address(0), "");

        assertEq(loupe.facetAddress(ExampleFacetA.func1.selector), address(0));
        assertEq(loupe.facetAddress(ExampleFacetA.setValue.selector), address(0));
        assertEq(loupe.facetFunctionSelectors(address(facetA)).length, facetASelectors().length - 2);
        assertEq(loupe.facetAddresses().length, 4);

        vm.expectRevert(abi.encodeWithSelector(FunctionNotFound.selector, ExampleFacetA.func1.selector));
        exampleA.func1();
        // untouched selectors still work
        assertEq(exampleA.func2(), 2);
        assertLoupeConsistent();
    }

    function test_RemoveAllSelectorsRemovesTheFacet() public {
        addFacetA();
        cut.diamondCut(singleCut(address(0), REMOVE, facetASelectors()), address(0), "");
        assertEq(loupe.facetAddresses().length, 3);
        assertEq(loupe.facetFunctionSelectors(address(facetA)).length, 0);
        assertLoupeConsistent();
        // and it can be added again afterwards
        addFacetA();
        assertEq(loupe.facetAddresses().length, 4);
        assertEq(exampleA.version(), 1);
        assertLoupeConsistent();
    }

    function test_RemoveMiddleFacetKeepsBookkeepingConsistent() public {
        addFacetA();
        cut.diamondCut(singleCut(address(facetB), ADD, facetBSelectors()), address(0), "");
        assertEq(loupe.facetAddresses().length, 5);
        // remove facetA, which sits between ownership and facetB
        cut.diamondCut(singleCut(address(0), REMOVE, facetASelectors()), address(0), "");
        address[] memory addrs = loupe.facetAddresses();
        assertEq(addrs.length, 4);
        assertEq(addrs[3], address(facetB), "last facet moved into the freed slot");
        assertLoupeConsistent();
        // facetB can still be removed cleanly from its new position
        cut.diamondCut(singleCut(address(0), REMOVE, facetBSelectors()), address(0), "");
        assertEq(loupe.facetAddresses().length, 3);
        assertLoupeConsistent();
    }

    function test_RemoveDiamondCutMakesTheDiamondImmutable() public {
        cut.diamondCut(singleCut(address(0), REMOVE, cutSelectors()), address(0), "");
        assertEq(loupe.facetAddress(IDiamondCut.diamondCut.selector), address(0));
        address[] memory addrs = loupe.facetAddresses();
        assertEq(addrs.length, 2);
        // The exact order is this implementation's swap-and-pop, not an
        // ERC-2535 requirement; it is pinned here to catch bookkeeping slips.
        assertEq(addrs[0], address(ownershipFacet), "last facet moved to slot 0");
        assertEq(addrs[1], address(loupeFacet));
        assertLoupeConsistent();
        assertFalse(erc165.supportsInterface(type(IDiamondCut).interfaceId), "ERC-165 follows the cut");
        assertTrue(erc165.supportsInterface(type(IDiamondLoupe).interfaceId));

        vm.expectRevert(abi.encodeWithSelector(FunctionNotFound.selector, IDiamondCut.diamondCut.selector));
        cut.diamondCut(singleCut(address(facetA), ADD, facetASelectors()), address(0), "");
    }

    function test_RemoveNonexistentFunctionReverts() public {
        vm.expectRevert(
            abi.encodeWithSelector(CannotRemoveFunctionThatDoesNotExist.selector, ExampleFacetA.version.selector)
        );
        cut.diamondCut(singleCut(address(0), REMOVE, one(ExampleFacetA.version.selector)), address(0), "");
    }

    function test_RemoveSameSelectorTwiceInOneCutReverts() public {
        addFacetA();
        vm.expectRevert(
            abi.encodeWithSelector(CannotRemoveFunctionThatDoesNotExist.selector, ExampleFacetA.version.selector)
        );
        cut.diamondCut(
            singleCut(address(0), REMOVE, two(ExampleFacetA.version.selector, ExampleFacetA.version.selector)),
            address(0),
            ""
        );
    }

    function test_RemoveWithNonZeroFacetAddressReverts() public {
        addFacetA();
        vm.expectRevert(abi.encodeWithSelector(RemoveFacetAddressMustBeZeroAddress.selector, address(facetA)));
        cut.diamondCut(singleCut(address(facetA), REMOVE, one(ExampleFacetA.version.selector)), address(0), "");
    }

    // ------------------------------------------------------------------
    // diamondCut: _init / _calldata
    // ------------------------------------------------------------------

    function test_InitRunsInsideTheDiamond() public {
        ExampleInit init = new ExampleInit();
        bytes memory data = abi.encodeCall(ExampleInit.init, (99));
        IDiamond.FacetCut[] memory cuts = singleCut(address(facetA), ADD, facetASelectors());
        vm.expectEmit(true, true, true, true, address(send));
        emit DiamondCut(cuts, address(init), data);
        cut.diamondCut(cuts, address(init), data);
        assertEq(exampleA.getValue(), 99);
    }

    function test_InitWithoutAnyCutsIsAllowed() public {
        addFacetA();
        ExampleInit init = new ExampleInit();
        IDiamond.FacetCut[] memory none;
        cut.diamondCut(none, address(init), abi.encodeCall(ExampleInit.init, (123)));
        assertEq(exampleA.getValue(), 123);
    }

    function test_ZeroInitIgnoresCalldata() public {
        // ERC-2535: when _init is address(0) the _calldata is not executed,
        // but the DiamondCut event still records whatever was passed.
        IDiamond.FacetCut[] memory cuts = singleCut(address(facetA), ADD, facetASelectors());
        vm.expectEmit(true, true, true, true, address(send));
        emit DiamondCut(cuts, address(0), hex"deadbeef");
        cut.diamondCut(cuts, address(0), hex"deadbeef");
        assertEq(exampleA.version(), 1);
        assertEq(exampleA.getValue(), 0);
    }

    function test_InitWithoutCodeReverts() public {
        vm.expectRevert(
            abi.encodeWithSelector(
                NoBytecodeAtAddress.selector, stranger, string("LibDiamondCut: _init address has no code")
            )
        );
        cut.diamondCut(singleCut(address(facetA), ADD, facetASelectors()), stranger, hex"12345678");
    }

    function test_InitRevertBubblesReasonString() public {
        RevertingInit bad = new RevertingInit();
        vm.expectRevert(bytes("init failed"));
        cut.diamondCut(singleCut(address(facetA), ADD, facetASelectors()), address(bad), abi.encodeCall(RevertingInit.fail, ()));
    }

    function test_InitRevertBubblesCustomError() public {
        RevertingInit bad = new RevertingInit();
        vm.expectRevert(abi.encodeWithSelector(RevertingInit.InitFailed.selector, 7));
        cut.diamondCut(
            singleCut(address(facetA), ADD, facetASelectors()),
            address(bad),
            abi.encodeCall(RevertingInit.failWithCustomError, ())
        );
    }

    function test_InitRevertWithoutDataIsWrapped() public {
        RevertingInit bad = new RevertingInit();
        bytes memory data = abi.encodeCall(RevertingInit.failSilently, ());
        vm.expectRevert(abi.encodeWithSelector(InitializationFunctionReverted.selector, address(bad), data));
        cut.diamondCut(singleCut(address(facetA), ADD, facetASelectors()), address(bad), data);
    }

    function test_InitRevertRollsBackTheWholeCut() public {
        RevertingInit bad = new RevertingInit();
        vm.expectRevert(bytes("init failed"));
        cut.diamondCut(singleCut(address(facetA), ADD, facetASelectors()), address(bad), abi.encodeCall(RevertingInit.fail, ()));
        assertEq(loupe.facetAddress(ExampleFacetA.version.selector), address(0));
        assertEq(loupe.facetAddresses().length, 3);
    }

    // ------------------------------------------------------------------
    // fuzz
    // ------------------------------------------------------------------

    /// @dev Add up to 8 arbitrary selectors, then remove them one at a time in
    ///      a seed-chosen order. The loupe must stay consistent at every step.
    function testFuzz_AddThenRemoveSelectors(bytes4[8] memory raw, uint256 seed) public {
        bytes4[] memory tmp = new bytes4[](8);
        uint256 n;
        for (uint256 i; i < 8; i++) {
            bytes4 sel = raw[i];
            if (loupe.facetAddress(sel) != address(0)) continue; // already taken
            bool dup;
            for (uint256 j; j < n; j++) {
                if (tmp[j] == sel) {
                    dup = true;
                    break;
                }
            }
            if (dup) continue;
            tmp[n++] = sel;
        }
        vm.assume(n > 0);
        bytes4[] memory sels = new bytes4[](n);
        for (uint256 i; i < n; i++) {
            sels[i] = tmp[i];
        }

        cut.diamondCut(singleCut(address(facetA), ADD, sels), address(0), "");
        assertEq(loupe.facetAddresses().length, 4);
        assertEq(loupe.facetFunctionSelectors(address(facetA)).length, n);
        for (uint256 i; i < n; i++) {
            assertEq(loupe.facetAddress(sels[i]), address(facetA));
        }
        assertLoupeConsistent();

        for (uint256 step; step < n; step++) {
            uint256 remaining = n - step;
            uint256 pick = uint256(keccak256(abi.encode(seed, step))) % remaining;
            bytes4 victim = sels[pick];
            sels[pick] = sels[remaining - 1];
            cut.diamondCut(singleCut(address(0), REMOVE, one(victim)), address(0), "");
            assertEq(loupe.facetAddress(victim), address(0));
            assertEq(loupe.facetFunctionSelectors(address(facetA)).length, remaining - 1);
            assertLoupeConsistent();
        }
        assertEq(loupe.facetAddresses().length, 3);
    }

    function trim(bytes4[] memory a, uint256 n) internal pure returns (bytes4[] memory b) {
        b = new bytes4[](n);
        for (uint256 i; i < n; i++) {
            b[i] = a[i];
        }
    }

    function contains(bytes4[] memory a, uint256 n, bytes4 sel) internal pure returns (bool) {
        for (uint256 k; k < n; k++) {
            if (a[k] == sel) return true;
        }
        return false;
    }

    /// @dev Pick 1-3 distinct pool selectors that are valid for `op` (0 Add, 1 Replace onto `f`, 2 Remove).
    function pickSelectors(uint256 r, uint256 op, address f, bytes4[6] memory pool, address[6] memory model)
        internal
        pure
        returns (bytes4[] memory)
    {
        uint256 want = 1 + ((r >> 16) % 3);
        bytes4[] memory picked = new bytes4[](want);
        uint256 count;
        for (uint256 t; t < want; t++) {
            uint256 i = (r >> (24 + 8 * t)) % 6;
            if (contains(picked, count, pool[i])) continue;
            if (op == 0 && model[i] != address(0)) continue; // Add needs an unset selector
            if (op != 0 && model[i] == address(0)) continue; // Replace/Remove need a set one
            if (op == 1 && model[i] == f) continue; // Replace must change the facet
            picked[count++] = pool[i];
        }
        return trim(picked, count);
    }

    function applyToModel(bytes4[6] memory pool, address[6] memory model, bytes4[] memory sels, address f)
        internal
        pure
    {
        for (uint256 k; k < sels.length; k++) {
            for (uint256 i; i < 6; i++) {
                if (pool[i] == sels[k]) model[i] = f;
            }
        }
    }

    function assertMatchesModel(bytes4[6] memory pool, address[6] memory model, address[2] memory facets)
        internal
        view
    {
        uint256 countA;
        uint256 countB;
        for (uint256 i; i < 6; i++) {
            assertEq(loupe.facetAddress(pool[i]), model[i], "loupe disagrees with the model");
            if (model[i] == facets[0]) countA++;
            if (model[i] == facets[1]) countB++;
        }
        assertEq(loupe.facetFunctionSelectors(facets[0]).length, countA, "facetA selector count");
        assertEq(loupe.facetFunctionSelectors(facets[1]).length, countB, "facetB selector count");
        assertEq(loupe.facetAddresses().length, 3 + (countA > 0 ? 1 : 0) + (countB > 0 ? 1 : 0), "facet count");
        assertLoupeConsistent();
    }

    /// @dev Model-based: apply a seed-driven sequence of valid Add/Replace/Remove
    ///      cuts of 1-3 selectors over a pool of six selectors and two facets, and
    ///      compare the loupe (and the raw bookkeeping positions) with a simple
    ///      model after every cut. Membership and per-facet counts are asserted,
    ///      never ordering.
    function testFuzz_RandomCutSequence(uint256 seed) public {
        bytes4[6] memory pool = [
            ExampleFacetA.setValue.selector,
            ExampleFacetA.getValue.selector,
            ExampleFacetA.version.selector,
            ExampleFacetA.func1.selector,
            ExampleFacetB.funcB1.selector,
            ExampleFacetB.funcB2.selector
        ];
        address[2] memory facets = [address(facetA), address(facetB)];
        address[6] memory model; // model[i] == facet currently serving pool[i], or 0
        uint256 steps = 1 + (seed % 24);
        for (uint256 step; step < steps; step++) {
            uint256 r = uint256(keccak256(abi.encode(seed, step)));
            uint256 op = r % 3; // 0 Add, 1 Replace, 2 Remove
            address f = facets[(r >> 8) % 2];
            bytes4[] memory sels = pickSelectors(r, op, f, pool, model);
            if (sels.length == 0) continue;

            if (op == 0) {
                cut.diamondCut(singleCut(f, ADD, sels), address(0), "");
                applyToModel(pool, model, sels, f);
            } else if (op == 1) {
                cut.diamondCut(singleCut(f, REPLACE, sels), address(0), "");
                applyToModel(pool, model, sels, f);
            } else {
                cut.diamondCut(singleCut(address(0), REMOVE, sels), address(0), "");
                applyToModel(pool, model, sels, address(0));
            }
            assertMatchesModel(pool, model, facets);
        }
    }

    // ------------------------------------------------------------------
    // init ordering and storage layout
    // ------------------------------------------------------------------

    function test_InitRunsAfterTheCutsAndAfterTheDiamondCutEvent() public {
        ObservingInit obs = new ObservingInit();
        IDiamond.FacetCut[] memory cuts = singleCut(address(facetA), ADD, facetASelectors());
        bytes memory data = abi.encodeCall(ObservingInit.observe, (ExampleFacetA.version.selector));

        vm.recordLogs();
        cut.diamondCut(cuts, address(obs), data);

        // the init looked up `version` through the loupe and found facetA already registered
        assertEq(exampleA.getValue(), uint256(uint160(address(facetA))), "cuts were applied before _init ran");

        // and DiamondCut was emitted before the init's own event
        Vm.Log[] memory logs = vm.getRecordedLogs();
        uint256 cutIndex = type(uint256).max;
        uint256 observedIndex = type(uint256).max;
        for (uint256 i; i < logs.length; i++) {
            if (logs[i].emitter != address(send)) continue;
            if (logs[i].topics[0] == DIAMOND_CUT_TOPIC) cutIndex = i;
            if (logs[i].topics[0] == OBSERVED_TOPIC) observedIndex = i;
        }
        assertTrue(cutIndex != type(uint256).max, "DiamondCut emitted");
        assertTrue(observedIndex != type(uint256).max, "init event emitted");
        assertLt(cutIndex, observedIndex, "DiamondCut precedes the init call");
    }

    /// @dev Pins LibDiamond.DiamondStorage's slot positions. Facets deployed
    ///      later read this layout from the live diamond, so any reorder is an
    ///      upgrade-breaking change and must fail here.
    function test_StorageLayoutIsPinned() public {
        ExampleInit init = new ExampleInit();
        cut.diamondCut(
            singleCut(address(facetA), ADD, facetASelectors()),
            address(init),
            abi.encodeCall(ExampleInit.registerInterface, (bytes4(0x12345678)))
        );
        uint256 base = uint256(keccak256("diamond.standard.diamond.storage"));

        // +4: contractOwner
        assertEq(address(uint160(uint256(vm.load(address(send), bytes32(base + 4))))), owner, "owner slot");
        // +5: pendingOwner (its own slot: two addresses do not pack into one)
        assertEq(uint256(vm.load(address(send), bytes32(base + 5))), 0, "no pending owner yet");
        ownable.transferOwnership(stranger);
        assertEq(uint256(vm.load(address(send), bytes32(base + 5))), uint256(uint160(stranger)), "pending owner slot");
        assertEq(address(uint160(uint256(vm.load(address(send), bytes32(base + 4))))), owner, "owner slot untouched");
        // +2: facetAddresses (length in the slot, elements at keccak(slot))
        assertEq(uint256(vm.load(address(send), bytes32(base + 2))), 4, "facetAddresses length");
        bytes32 elements = keccak256(abi.encode(base + 2));
        assertEq(
            address(uint160(uint256(vm.load(address(send), bytes32(uint256(elements) + 3))))),
            address(facetA),
            "facetAddresses[3]"
        );
        // +0: selectorToFacetAndPosition[selector] = address (low 20 bytes) | uint96 position (high 12 bytes)
        bytes32 entry = keccak256(abi.encode(bytes32(ExampleFacetA.func2.selector), base));
        uint256 packed = uint256(vm.load(address(send), entry));
        assertEq(address(uint160(packed)), address(facetA), "selector -> facet");
        assertEq(packed >> 160, facetASelectors().length - 1, "func2 is facetA's last selector");
        // +1: facetFunctionSelectors[facet] = { bytes4[] functionSelectors; uint256 facetAddressPosition }
        bytes32 facetEntry = keccak256(abi.encode(address(facetA), base + 1));
        assertEq(uint256(vm.load(address(send), facetEntry)), facetASelectors().length, "selector array length");
        assertEq(uint256(vm.load(address(send), bytes32(uint256(facetEntry) + 1))), 3, "facetAddressPosition");
        // +3: supportedInterfaces[id]
        bytes32 flag = keccak256(abi.encode(bytes32(bytes4(0x12345678)), base + 3));
        assertEq(uint256(vm.load(address(send), flag)), 1, "custom ERC-165 flag");
        assertTrue(erc165.supportsInterface(0x12345678));
    }

    // ------------------------------------------------------------------
    // more diamondCut shapes
    // ------------------------------------------------------------------

    function test_ReplaceOntoAnAlreadyRegisteredFacet() public {
        addFacetA();
        cut.diamondCut(singleCut(address(facetB), ADD, facetBSelectors()), address(0), "");
        uint256 before = loupe.facetAddresses().length;
        cut.diamondCut(
            singleCut(address(facetB), REPLACE, two(ExampleFacetA.version.selector, ExampleFacetA.getValue.selector)),
            address(0),
            ""
        );
        assertEq(loupe.facetAddresses().length, before, "facetB must not be listed twice");
        assertEq(loupe.facetFunctionSelectors(address(facetB)).length, facetBSelectors().length + 2);
        assertEq(loupe.facetFunctionSelectors(address(facetA)).length, facetASelectors().length - 2);
        assertEq(exampleA.version(), 2);
        assertLoupeConsistent();

        // removing the second replaced selector relies on the position written for it
        cut.diamondCut(singleCut(address(0), REMOVE, one(ExampleFacetA.getValue.selector)), address(0), "");
        assertEq(loupe.facetAddress(ExampleFacetA.getValue.selector), address(0));
        assertEq(loupe.facetAddress(ExampleFacetA.version.selector), address(facetB));
        assertEq(loupe.facetFunctionSelectors(address(facetB)).length, facetBSelectors().length + 1);
        assertEq(exampleA.version(), 2);
        assertLoupeConsistent();
    }

    function test_MixedAddReplaceRemoveInOneCut() public {
        addFacetA();
        IDiamond.FacetCut[] memory cuts = new IDiamond.FacetCut[](3);
        cuts[0] = IDiamond.FacetCut(address(facetB), ADD, facetBSelectors());
        cuts[1] = IDiamond.FacetCut(address(facetB), REPLACE, one(ExampleFacetA.version.selector));
        cuts[2] = IDiamond.FacetCut(address(0), REMOVE, two(ExampleFacetA.func1.selector, ExampleFacetA.func2.selector));
        vm.expectEmit(true, true, true, true, address(send));
        emit DiamondCut(cuts, address(0), "");
        cut.diamondCut(cuts, address(0), "");

        assertEq(exampleA.version(), 2);
        assertEq(ExampleFacetB(address(send)).funcB1(), 11);
        assertEq(loupe.facetAddress(ExampleFacetA.func1.selector), address(0));
        assertEq(loupe.facetFunctionSelectors(address(facetA)).length, facetASelectors().length - 3);
        assertEq(loupe.facetFunctionSelectors(address(facetB)).length, facetBSelectors().length + 1);
        assertLoupeConsistent();
    }

    function test_ReplaceSameSelectorTwiceInOneCutReverts() public {
        addFacetA();
        vm.expectRevert(
            abi.encodeWithSelector(
                CannotReplaceFunctionWithTheSameFunctionFromTheSameFacet.selector, ExampleFacetA.version.selector
            )
        );
        cut.diamondCut(
            singleCut(address(facetB), REPLACE, two(ExampleFacetA.version.selector, ExampleFacetA.version.selector)),
            address(0),
            ""
        );
        assertEq(loupe.facetAddress(ExampleFacetA.version.selector), address(facetA), "first move rolled back");
    }

    function test_ReplaceStatefulFunctionKeepsState() public {
        addFacetA();
        exampleA.setValue(77);
        cut.diamondCut(singleCut(address(facetB), REPLACE, one(ExampleFacetA.getValue.selector)), address(0), "");
        assertEq(loupe.facetAddress(ExampleFacetA.getValue.selector), address(facetB));
        assertEq(exampleA.getValue(), 77, "the new facet reads the diamond's storage");
        exampleA.setValue(78); // still served by facetA
        assertEq(exampleA.getValue(), 78);
    }

    function test_MisroutedSelectorRevertsInsideTheFacet() public {
        // diamondCut cannot check that a facet implements a selector. Calling a
        // misrouted selector fails in the facet's own dispatcher with no data.
        cut.diamondCut(singleCut(address(facetA), ADD, one(ExampleFacetB.funcB1.selector)), address(0), "");
        assertEq(loupe.facetAddress(ExampleFacetB.funcB1.selector), address(facetA));
        (bool ok, bytes memory ret) = address(send).call(abi.encodeCall(ExampleFacetB.funcB1, ()));
        assertFalse(ok);
        assertEq(ret.length, 0);
    }

    // ------------------------------------------------------------------
    // immutable functions and the diamond as a facet
    // ------------------------------------------------------------------

    function test_ImmutableFunctionsAreRegisteredAtDeployment() public {
        bytes4 sel = ImmutableSend.immutableVersion.selector;
        IDiamond.FacetCut[] memory cuts = baseCuts();
        bytes memory initData = abi.encodeCall(DiamondInit.init, ());
        // the subclass registers itself from its constructor; predict its address only
        // to check the second DiamondCut event it emits
        address predicted = vm.computeCreateAddress(address(this), vm.getNonce(address(this)));
        IDiamond.FacetCut[] memory selfCut = singleCut(predicted, ADD, one(sel));

        vm.expectEmit(true, true, true, true, predicted);
        emit DiamondCut(cuts, address(diamondInit), initData);
        vm.expectEmit(true, true, true, true, predicted);
        emit DiamondCut(selfCut, address(0), "");
        ImmutableSend im = new ImmutableSend(cuts, SendArgs(owner, address(diamondInit), initData));
        assertEq(address(im), predicted);

        IDiamondLoupe l = IDiamondLoupe(address(im));
        assertEq(l.facetAddress(sel), address(im), "loupe reports the diamond itself");
        assertEq(l.facetAddresses().length, 4);
        assertEq(im.immutableVersion(), 42, "dispatched by the diamond's own code");
        assertLoupeConsistentFor(l);

        // immutable functions can never be replaced or removed
        vm.expectRevert(abi.encodeWithSelector(CannotReplaceImmutableFunction.selector, sel));
        IDiamondCut(address(im)).diamondCut(singleCut(address(facetA), REPLACE, one(sel)), address(0), "");
        vm.expectRevert(abi.encodeWithSelector(CannotRemoveImmutableFunction.selector, sel));
        IDiamondCut(address(im)).diamondCut(singleCut(address(0), REMOVE, one(sel)), address(0), "");
    }

    function test_SelfRegisteredSelectorWithoutCodeRevertsInsteadOfRecursing() public {
        // Registration cannot check that the diamond implements the selector. If it
        // does not, the fallback must refuse to delegatecall into the diamond itself.
        address predicted = vm.computeCreateAddress(address(this), vm.getNonce(address(this)));
        IDiamond.FacetCut[] memory base = baseCuts();
        IDiamond.FacetCut[] memory cuts = new IDiamond.FacetCut[](4);
        cuts[0] = base[0];
        cuts[1] = base[1];
        cuts[2] = base[2];
        cuts[3] = IDiamond.FacetCut(predicted, ADD, one(bytes4(0x12345678)));
        Send d = new Send(cuts, SendArgs(owner, address(0), ""));
        assertEq(IDiamondLoupe(address(d)).facetAddress(0x12345678), address(d));

        uint256 before = gasleft();
        (bool ok, bytes memory ret) = address(d).call(abi.encodeWithSelector(bytes4(0x12345678)));
        assertFalse(ok);
        assertEq(ret, abi.encodeWithSelector(FunctionNotFound.selector, bytes4(0x12345678)));
        assertLt(before - gasleft(), 50_000, "no recursion");
    }

    function test_ReplaceOntoTheDiamondDuringConstructionReverts() public {
        // immutable functions are added at deployment, never replaced in
        address predicted = vm.computeCreateAddress(address(this), vm.getNonce(address(this)));
        IDiamond.FacetCut[] memory base = baseCuts();
        IDiamond.FacetCut[] memory cuts = new IDiamond.FacetCut[](5);
        cuts[0] = base[0];
        cuts[1] = base[1];
        cuts[2] = base[2];
        cuts[3] = IDiamond.FacetCut(address(facetA), ADD, one(ExampleFacetA.version.selector));
        cuts[4] = IDiamond.FacetCut(predicted, REPLACE, one(ExampleFacetA.version.selector));
        vm.expectRevert(
            abi.encodeWithSelector(CannotRegisterDiamondAsFacet.selector, one(ExampleFacetA.version.selector))
        );
        new Send(cuts, SendArgs(owner, address(0), ""));
    }

    function test_DiamondCannotBecomeItsOwnFacetAfterDeployment() public {
        bytes4[] memory s = one(ExampleFacetA.version.selector);
        vm.expectRevert(abi.encodeWithSelector(CannotRegisterDiamondAsFacet.selector, s));
        cut.diamondCut(singleCut(address(send), ADD, s), address(0), "");

        addFacetA();
        vm.expectRevert(abi.encodeWithSelector(CannotRegisterDiamondAsFacet.selector, s));
        cut.diamondCut(singleCut(address(send), REPLACE, s), address(0), "");
        assertEq(loupe.facetAddress(ExampleFacetA.version.selector), address(facetA));
    }

    // ------------------------------------------------------------------
    // value handling
    // ------------------------------------------------------------------

    function test_ConstructorAcceptsValueWithAPayableInit() public {
        vm.deal(address(this), 2 ether);
        Send funded = new Send{value: 1 ether}(
            baseCuts(), SendArgs(owner, address(diamondInit), abi.encodeCall(DiamondInit.init, ()))
        );
        assertEq(address(funded).balance, 1 ether);
        assertTrue(IERC165(address(funded)).supportsInterface(type(IDiamondLoupe).interfaceId));
    }

    function test_ConstructorValueWithANonPayableInitReverts() public {
        vm.deal(address(this), 2 ether);
        ExampleInit init = new ExampleInit(); // init(uint256) is not payable
        bytes memory data = abi.encodeCall(ExampleInit.init, (1));
        vm.expectRevert(abi.encodeWithSelector(InitializationFunctionReverted.selector, address(init), data));
        new Send{value: 1 ether}(baseCuts(), SendArgs(owner, address(init), data));
    }

    function test_ValueToANonPayableFacetFunctionReverts() public {
        addFacetA();
        vm.deal(address(this), 1 ether);
        (bool ok, bytes memory ret) = address(send).call{value: 1 wei}(abi.encodeCall(ExampleFacetA.setValue, (1)));
        assertFalse(ok, "non-payable facet function rejects value under delegatecall");
        assertEq(ret.length, 0);
        assertEq(address(send).balance, 0);
    }

    // ------------------------------------------------------------------
    // facets called directly, short calldata, ERC-165 details
    // ------------------------------------------------------------------

    function test_DirectCallsToFacetsAreHarmless() public {
        // A facet's own storage has no owner, so nobody can cut or transfer "on" the facet ...
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, address(this), address(0)));
        cutFacet.diamondCut(singleCut(address(facetA), ADD, facetASelectors()), address(0), "");
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, address(this), address(0)));
        ownershipFacet.transferOwnership(address(this));
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, address(this), address(0)));
        ownershipFacet.renounceOwnership();
        vm.expectRevert(abi.encodeWithSelector(NotPendingOwner.selector, address(this), address(0)));
        ownershipFacet.acceptOwnership();
        assertEq(ownershipFacet.owner(), address(0));
        assertEq(ownershipFacet.pendingOwner(), address(0));
        assertEq(loupeFacet.facetAddresses().length, 0);
        assertEq(loupeFacet.facetAddress(IDiamondCut.diamondCut.selector), address(0));
        // ... and the diamond is untouched
        assertEq(ownable.owner(), owner);
        assertEq(loupe.facetAddresses().length, 3);
    }

    function test_ShortCalldataIsDispatchedOnTheZeroPaddedSelector() public {
        (bool ok, bytes memory ret) = address(send).call(hex"ab");
        assertFalse(ok);
        assertEq(ret, abi.encodeWithSelector(FunctionNotFound.selector, bytes4(0xab000000)));

        // once 0xab000000 is registered, the one-byte call reaches the facet (whose
        // dispatcher rejects the short calldata with no data)
        cut.diamondCut(singleCut(address(facetA), ADD, one(bytes4(0xab000000))), address(0), "");
        (ok, ret) = address(send).call(hex"ab");
        assertFalse(ok);
        assertEq(ret.length, 0, "reached the facet");
    }

    function test_SupportsInterfaceStaysUnderTheERC165GasBound() public view {
        uint256 before = gasleft();
        erc165.supportsInterface(type(IDiamondLoupe).interfaceId);
        uint256 used = before - gasleft();
        assertLt(used, 30_000, "ERC-165 requires < 30,000 gas, measured through the fallback");
    }

    function test_SupportsInterfaceReflectsRegisteredSelectors() public {
        // only the loupe facet is cut in
        Send d = new Send(singleCut(address(loupeFacet), ADD, loupeSelectors()), SendArgs(owner, address(0), ""));
        IERC165 e = IERC165(address(d));
        assertTrue(e.supportsInterface(type(IERC165).interfaceId));
        assertTrue(e.supportsInterface(type(IDiamondLoupe).interfaceId));
        assertFalse(e.supportsInterface(type(IDiamondCut).interfaceId));
        assertFalse(e.supportsInterface(type(IERC173).interfaceId));

        // partial registration is not enough: loupe without facetAddress, ownership with owner only
        bytes4[] memory partialLoupe = new bytes4[](4);
        partialLoupe[0] = IDiamondLoupe.facets.selector;
        partialLoupe[1] = IDiamondLoupe.facetFunctionSelectors.selector;
        partialLoupe[2] = IDiamondLoupe.facetAddresses.selector;
        partialLoupe[3] = IERC165.supportsInterface.selector;
        IDiamond.FacetCut[] memory cuts = new IDiamond.FacetCut[](2);
        cuts[0] = IDiamond.FacetCut(address(loupeFacet), ADD, partialLoupe);
        cuts[1] = IDiamond.FacetCut(address(ownershipFacet), ADD, one(IERC173.owner.selector));
        Send p = new Send(cuts, SendArgs(owner, address(0), ""));
        assertTrue(IERC165(address(p)).supportsInterface(type(IERC165).interfaceId));
        assertFalse(IERC165(address(p)).supportsInterface(type(IDiamondLoupe).interfaceId));
        assertFalse(IERC165(address(p)).supportsInterface(type(IERC173).interfaceId));
    }

    // ------------------------------------------------------------------
    // DiamondMultiInit
    // ------------------------------------------------------------------

    function multiInitCalldata(address[] memory inits, bytes[] memory datas) internal pure returns (bytes memory) {
        return abi.encodeCall(DiamondMultiInit.multiInit, (inits, datas));
    }

    function test_MultiInitRunsEveryInitialiserInOrder() public {
        DiamondMultiInit multi = new DiamondMultiInit();
        ExampleInit init = new ExampleInit();
        ObservingInit obs = new ObservingInit();
        address[] memory inits = new address[](3);
        bytes[] memory datas = new bytes[](3);
        inits[0] = address(init);
        datas[0] = abi.encodeCall(ExampleInit.registerInterface, (bytes4(0x12345678)));
        inits[1] = address(init);
        datas[1] = abi.encodeCall(ExampleInit.init, (5));
        inits[2] = address(obs);
        datas[2] = abi.encodeCall(ObservingInit.observe, (ExampleFacetA.version.selector));

        IDiamond.FacetCut[] memory cuts = singleCut(address(facetA), ADD, facetASelectors());
        bytes memory data = multiInitCalldata(inits, datas);
        vm.expectEmit(true, true, true, true, address(send));
        emit DiamondCut(cuts, address(multi), data);
        cut.diamondCut(cuts, address(multi), data);

        assertTrue(erc165.supportsInterface(0x12345678));
        // init(5) ran, then observe() overwrote the value: the list runs in order
        assertEq(exampleA.getValue(), uint256(uint160(address(facetA))));
    }

    function test_MultiInitWorksInAFundedConstructor() public {
        // every initialiser in the list runs with the constructor's msg.value, so a
        // funded deployment needs payable initialisers all the way down
        DiamondMultiInit multi = new DiamondMultiInit();
        PayableInit payableInit = new PayableInit();
        address[] memory inits = new address[](2);
        bytes[] memory datas = new bytes[](2);
        inits[0] = address(diamondInit);
        datas[0] = abi.encodeCall(DiamondInit.init, ());
        inits[1] = address(payableInit);
        datas[1] = abi.encodeCall(PayableInit.init, (9));
        IDiamond.FacetCut[] memory base = baseCuts();
        IDiamond.FacetCut[] memory cuts = new IDiamond.FacetCut[](4);
        cuts[0] = base[0];
        cuts[1] = base[1];
        cuts[2] = base[2];
        cuts[3] = IDiamond.FacetCut(address(facetA), ADD, facetASelectors());

        vm.deal(address(this), 1 ether);
        Send d = new Send{value: 1 wei}(cuts, SendArgs(owner, address(multi), multiInitCalldata(inits, datas)));
        assertEq(ExampleFacetA(address(d)).getValue(), 9);
        assertEq(address(d).balance, 1 wei);

        // a non-payable initialiser in the list rejects the value, as it would alone
        ExampleInit init = new ExampleInit();
        inits[1] = address(init);
        datas[1] = abi.encodeCall(ExampleInit.init, (9));
        vm.expectRevert(abi.encodeWithSelector(InitializationFunctionReverted.selector, address(init), datas[1]));
        new Send{value: 1 wei}(cuts, SendArgs(owner, address(multi), multiInitCalldata(inits, datas)));
    }

    function test_MultiInitLengthMismatchReverts() public {
        DiamondMultiInit multi = new DiamondMultiInit();
        address[] memory inits = new address[](1);
        inits[0] = address(diamondInit);
        bytes[] memory datas = new bytes[](0);
        IDiamond.FacetCut[] memory none;
        vm.expectRevert(abi.encodeWithSelector(InitializerCountMismatch.selector, 1, 0));
        cut.diamondCut(none, address(multi), multiInitCalldata(inits, datas));
    }

    function test_MultiInitRejectsAZeroInitializer() public {
        DiamondMultiInit multi = new DiamondMultiInit();
        address[] memory inits = new address[](2);
        bytes[] memory datas = new bytes[](2);
        inits[0] = address(diamondInit);
        datas[0] = abi.encodeCall(DiamondInit.init, ());
        inits[1] = address(0);
        datas[1] = "";
        IDiamond.FacetCut[] memory none;
        vm.expectRevert(abi.encodeWithSelector(ZeroInitializer.selector, 1));
        cut.diamondCut(none, address(multi), multiInitCalldata(inits, datas));
    }

    function test_MultiInitBubblesANestedRevertAndRollsBack() public {
        DiamondMultiInit multi = new DiamondMultiInit();
        RevertingInit bad = new RevertingInit();
        address[] memory inits = new address[](1);
        bytes[] memory datas = new bytes[](1);
        inits[0] = address(bad);
        datas[0] = abi.encodeCall(RevertingInit.fail, ());
        vm.expectRevert(bytes("init failed"));
        cut.diamondCut(singleCut(address(facetA), ADD, facetASelectors()), address(multi), multiInitCalldata(inits, datas));
        assertEq(loupe.facetAddress(ExampleFacetA.version.selector), address(0), "cut rolled back");
    }

    function test_MultiInitRefusesDirectCalls() public {
        DiamondMultiInit multi = new DiamondMultiInit();
        address[] memory inits;
        bytes[] memory datas;
        vm.expectRevert(NotDelegatecalled.selector);
        multi.multiInit(inits, datas);
    }

    // ------------------------------------------------------------------
    // the reference repository's regression scenario
    // ------------------------------------------------------------------

    /// @dev Omni-Kingdoms' test/cacheBugTest.js: add eleven arbitrary selectors,
    ///      then remove owner() and two of them in one cut; membership must be exact.
    function test_ReferenceCacheBugScenario() public {
        bytes4[11] memory sels = [
            bytes4(0x19e3b533),
            0x0716c2ae,
            0x11046047,
            0xcf3bbe18,
            0x24c1d5a7,
            0xcbb835f6,
            0xcbb835f7,
            0xcbb835f8,
            0xcbb835f9,
            0xcbb835fa,
            0xcbb835fb
        ];
        bytes4[] memory add = new bytes4[](11);
        for (uint256 i; i < 11; i++) {
            add[i] = sels[i];
        }
        cut.diamondCut(singleCut(address(facetA), ADD, add), address(0), "");

        bytes4[] memory rm = new bytes4[](3);
        rm[0] = IERC173.owner.selector;
        rm[1] = sels[5];
        rm[2] = sels[10];
        cut.diamondCut(singleCut(address(0), REMOVE, rm), address(0), "");

        bytes4[] memory left = loupe.facetFunctionSelectors(address(facetA));
        assertEq(left.length, 9);
        for (uint256 i; i < 11; i++) {
            assertEq(contains(left, left.length, sels[i]), i != 5 && i != 10, "membership");
        }
        assertEq(loupe.facetAddress(IERC173.owner.selector), address(0));
        bytes4[] memory ownershipLeft = loupe.facetFunctionSelectors(address(ownershipFacet));
        bytes4[] memory ownershipAll = ownershipSelectors();
        assertEq(ownershipLeft.length, ownershipAll.length - 1);
        for (uint256 i; i < ownershipAll.length; i++) {
            assertEq(contains(ownershipLeft, ownershipLeft.length, ownershipAll[i]), i != 0, "ownership membership");
        }
        assertFalse(erc165.supportsInterface(type(IERC173).interfaceId), "ERC-173 no longer advertised");
        assertLoupeConsistent();
    }
}
