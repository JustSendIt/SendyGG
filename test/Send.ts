import { expect } from "chai";
import { network } from "hardhat";

import {
  FacetCutAction,
  INTERFACE_IDS,
  findFacetPosition,
  getSelector,
  getSelectors,
  mergeAbis,
  planFacetUpgrade,
  removeSelectors,
} from "../lib/diamond.ts";
import SendModule from "../ignition/modules/Send.ts";

const { ethers, ignition, networkHelpers } = await network.create();

const ZERO = ethers.ZeroAddress;

async function deploySendFixture() {
  const [owner, stranger] = await ethers.getSigners();

  const diamondCutFacet = await ethers.deployContract("DiamondCutFacet");
  const diamondLoupeFacet = await ethers.deployContract("DiamondLoupeFacet");
  const ownershipFacet = await ethers.deployContract("OwnershipFacet");
  const diamondInit = await ethers.deployContract("DiamondInit");

  const cuts = [
    {
      facetAddress: await diamondCutFacet.getAddress(),
      action: FacetCutAction.Add,
      functionSelectors: getSelectors(diamondCutFacet.interface),
    },
    {
      facetAddress: await diamondLoupeFacet.getAddress(),
      action: FacetCutAction.Add,
      functionSelectors: getSelectors(diamondLoupeFacet.interface),
    },
    {
      facetAddress: await ownershipFacet.getAddress(),
      action: FacetCutAction.Add,
      functionSelectors: getSelectors(ownershipFacet.interface),
    },
  ];

  const send = await ethers.deployContract("Send", [
    cuts,
    {
      owner: owner.address,
      init: await diamondInit.getAddress(),
      initCalldata: diamondInit.interface.encodeFunctionData("init"),
    },
  ]);
  const address = await send.getAddress();

  // The diamond seen through each facet's ABI.
  const cut = await ethers.getContractAt("DiamondCutFacet", address);
  const loupe = await ethers.getContractAt("DiamondLoupeFacet", address);
  const ownable = await ethers.getContractAt("OwnershipFacet", address);
  const exampleA = await ethers.getContractAt("ExampleFacetA", address);

  const facetA = await ethers.deployContract("ExampleFacetA");
  const facetB = await ethers.deployContract("ExampleFacetB");

  return {
    owner,
    stranger,
    send,
    address,
    cut,
    loupe,
    ownable,
    exampleA,
    diamondCutFacet,
    diamondLoupeFacet,
    ownershipFacet,
    diamondInit,
    facetA,
    facetB,
  };
}

describe("Send diamond", function () {
  describe("deployment", function () {
    it("registers the three standard facets with their selectors", async function () {
      const { loupe, diamondCutFacet, diamondLoupeFacet, ownershipFacet } =
        await networkHelpers.loadFixture(deploySendFixture);

      expect(await loupe.facetAddresses()).to.deep.equal([
        await diamondCutFacet.getAddress(),
        await diamondLoupeFacet.getAddress(),
        await ownershipFacet.getAddress(),
      ]);

      const facets = await loupe.facets();
      expect(facets.length).to.equal(3);
      expect([...facets[0].functionSelectors]).to.deep.equal(getSelectors(diamondCutFacet.interface));
      expect([...facets[1].functionSelectors]).to.deep.equal(getSelectors(diamondLoupeFacet.interface));
      expect([...facets[2].functionSelectors]).to.deep.equal(getSelectors(ownershipFacet.interface));
    });

    it("routes every selector to its facet", async function () {
      const { loupe, diamondCutFacet, diamondLoupeFacet, ownershipFacet } =
        await networkHelpers.loadFixture(deploySendFixture);
      for (const [facet, iface] of [
        [diamondCutFacet, diamondCutFacet.interface],
        [diamondLoupeFacet, diamondLoupeFacet.interface],
        [ownershipFacet, ownershipFacet.interface],
      ] as const) {
        for (const selector of getSelectors(iface)) {
          expect(await loupe.facetAddress(selector)).to.equal(await facet.getAddress());
        }
      }
      expect(await loupe.facetAddress("0xdeadbeef")).to.equal(ZERO);
    });

    it("supports the standard ERC-165 interface ids", async function () {
      const { loupe } = await networkHelpers.loadFixture(deploySendFixture);
      expect(await loupe.supportsInterface(INTERFACE_IDS.ERC165)).to.equal(true);
      expect(await loupe.supportsInterface(INTERFACE_IDS.DiamondCut)).to.equal(true);
      expect(await loupe.supportsInterface(INTERFACE_IDS.DiamondLoupe)).to.equal(true);
      expect(await loupe.supportsInterface(INTERFACE_IDS.ERC173)).to.equal(true);
      expect(await loupe.supportsInterface("0xffffffff")).to.equal(false);
    });

    it("refuses a zero owner", async function () {
      const { send, diamondCutFacet } = await networkHelpers.loadFixture(deploySendFixture);
      const cuts = [
        { facetAddress: await diamondCutFacet.getAddress(), action: FacetCutAction.Add, functionSelectors: getSelectors(diamondCutFacet.interface) },
      ];
      await expect(
        ethers.deployContract("Send", [cuts, { owner: ZERO, init: ZERO, initCalldata: "0x" }]),
      ).to.be.revertedWithCustomError(send, "OwnerIsZeroAddress");
    });

    it("sets the owner", async function () {
      const { ownable, owner } = await networkHelpers.loadFixture(deploySendFixture);
      expect(await ownable.owner()).to.equal(owner.address);
    });

    it("reverts unknown selectors with FunctionNotFound", async function () {
      const { send, address, owner } = await networkHelpers.loadFixture(deploySendFixture);
      await expect(owner.sendTransaction({ to: address, data: "0xdeadbeef" }))
        .to.be.revertedWithCustomError(send, "FunctionNotFound")
        .withArgs("0xdeadbeef");
    });

    it("can be funded in its constructor", async function () {
      const { owner, diamondCutFacet, diamondLoupeFacet, ownershipFacet, diamondInit } =
        await networkHelpers.loadFixture(deploySendFixture);
      const cuts = [
        { facetAddress: await diamondCutFacet.getAddress(), action: FacetCutAction.Add, functionSelectors: getSelectors(diamondCutFacet.interface) },
        { facetAddress: await diamondLoupeFacet.getAddress(), action: FacetCutAction.Add, functionSelectors: getSelectors(diamondLoupeFacet.interface) },
        { facetAddress: await ownershipFacet.getAddress(), action: FacetCutAction.Add, functionSelectors: getSelectors(ownershipFacet.interface) },
      ];
      const funded = await ethers.deployContract(
        "Send",
        [cuts, { owner: owner.address, init: await diamondInit.getAddress(), initCalldata: diamondInit.interface.encodeFunctionData("init") }],
        { value: 1000n },
      );
      expect(await ethers.provider.getBalance(await funded.getAddress())).to.equal(1000n);
    });

    it("accepts plain ETH transfers", async function () {
      const { address, stranger } = await networkHelpers.loadFixture(deploySendFixture);
      await expect(stranger.sendTransaction({ to: address, value: 1n })).to.changeEtherBalances(
        ethers,
        [stranger, address],
        [-1n, 1n],
      );
    });
  });

  describe("diamondCut", function () {
    it("lets the owner add a facet and emits DiamondCut", async function () {
      const { cut, loupe, exampleA, facetA } = await networkHelpers.loadFixture(deploySendFixture);
      const facetAddress = await facetA.getAddress();
      const selectors = getSelectors(facetA.interface);

      await expect(
        cut.diamondCut([{ facetAddress, action: FacetCutAction.Add, functionSelectors: selectors }], ZERO, "0x"),
      ).to.emit(cut, "DiamondCut");

      expect((await loupe.facetAddresses()).length).to.equal(4);
      expect([...(await loupe.facetFunctionSelectors(facetAddress))]).to.deep.equal(selectors);
      expect(await exampleA.version()).to.equal(1n);

      // facet code runs against the diamond's storage
      await exampleA.setValue(42n);
      expect(await exampleA.getValue()).to.equal(42n);
      expect(await facetA.getValue()).to.equal(0n);
    });

    it("rejects cuts from anyone but the owner", async function () {
      const { cut, owner, stranger, facetA } = await networkHelpers.loadFixture(deploySendFixture);
      await expect(
        cut.connect(stranger).diamondCut(
          [
            {
              facetAddress: await facetA.getAddress(),
              action: FacetCutAction.Add,
              functionSelectors: getSelectors(facetA.interface),
            },
          ],
          ZERO,
          "0x",
        ),
      )
        .to.be.revertedWithCustomError(cut, "NotContractOwner")
        .withArgs(stranger.address, owner.address);
    });

    it("rejects adding a selector that already exists", async function () {
      const { cut, ownershipFacet, facetA } = await networkHelpers.loadFixture(deploySendFixture);
      const ownerSelector = ownershipFacet.interface.getFunction("owner")!.selector;
      await expect(
        cut.diamondCut(
          [{ facetAddress: await facetA.getAddress(), action: FacetCutAction.Add, functionSelectors: [ownerSelector] }],
          ZERO,
          "0x",
        ),
      )
        .to.be.revertedWithCustomError(cut, "CannotAddFunctionToDiamondThatAlreadyExists")
        .withArgs(ownerSelector);
    });

    it("replaces a function with one from another facet", async function () {
      const { cut, loupe, exampleA, facetA, facetB } = await networkHelpers.loadFixture(deploySendFixture);
      const versionSelector = facetA.interface.getFunction("version")!.selector;
      await cut.diamondCut(
        [{ facetAddress: await facetA.getAddress(), action: FacetCutAction.Add, functionSelectors: getSelectors(facetA.interface) }],
        ZERO,
        "0x",
      );
      expect(await exampleA.version()).to.equal(1n);

      await cut.diamondCut(
        [{ facetAddress: await facetB.getAddress(), action: FacetCutAction.Replace, functionSelectors: [versionSelector] }],
        ZERO,
        "0x",
      );
      expect(await exampleA.version()).to.equal(2n);
      expect(await loupe.facetAddress(versionSelector)).to.equal(await facetB.getAddress());
    });

    it("removes functions and drops a facet with none left", async function () {
      const { cut, loupe, send, exampleA, facetA } = await networkHelpers.loadFixture(deploySendFixture);
      const selectors = getSelectors(facetA.interface);
      const versionSelector = facetA.interface.getFunction("version")!.selector;
      await cut.diamondCut(
        [{ facetAddress: await facetA.getAddress(), action: FacetCutAction.Add, functionSelectors: selectors }],
        ZERO,
        "0x",
      );

      await cut.diamondCut([{ facetAddress: ZERO, action: FacetCutAction.Remove, functionSelectors: [versionSelector] }], ZERO, "0x");
      await expect(exampleA.version()).to.be.revertedWithCustomError(send, "FunctionNotFound").withArgs(versionSelector);
      expect((await loupe.facetAddresses()).length).to.equal(4);

      const rest = selectors.filter((s) => s !== versionSelector);
      await cut.diamondCut([{ facetAddress: ZERO, action: FacetCutAction.Remove, functionSelectors: rest }], ZERO, "0x");
      expect((await loupe.facetAddresses()).length).to.equal(3);
      expect((await loupe.facetFunctionSelectors(await facetA.getAddress())).length).to.equal(0);
    });

    it("runs the init contract inside the diamond", async function () {
      const { cut, exampleA, facetA } = await networkHelpers.loadFixture(deploySendFixture);
      const init = await ethers.deployContract("ExampleInit");
      await cut.diamondCut(
        [{ facetAddress: await facetA.getAddress(), action: FacetCutAction.Add, functionSelectors: getSelectors(facetA.interface) }],
        await init.getAddress(),
        init.interface.encodeFunctionData("init", [99n]),
      );
      expect(await exampleA.getValue()).to.equal(99n);
    });

    it("rolls back the whole cut when init reverts", async function () {
      const { cut, loupe, facetA } = await networkHelpers.loadFixture(deploySendFixture);
      const bad = await ethers.deployContract("RevertingInit");
      await expect(
        cut.diamondCut(
          [{ facetAddress: await facetA.getAddress(), action: FacetCutAction.Add, functionSelectors: getSelectors(facetA.interface) }],
          await bad.getAddress(),
          bad.interface.encodeFunctionData("fail"),
        ),
      ).to.be.revertedWith("init failed");
      expect((await loupe.facetAddresses()).length).to.equal(3);
    });
  });

  describe("ownership", function () {
    async function addFacetA(facetA: Awaited<ReturnType<typeof deploySendFixture>>["facetA"]) {
      return [{ facetAddress: await facetA.getAddress(), action: FacetCutAction.Add, functionSelectors: getSelectors(facetA.interface) }];
    }

    it("transferOwnership only nominates; the nominee takes over by accepting", async function () {
      const { ownable, cut, facetA, owner, stranger } = await networkHelpers.loadFixture(deploySendFixture);
      const nominate = ownable.transferOwnership(stranger.address);
      await expect(nominate).to.emit(ownable, "OwnershipTransferStarted").withArgs(owner.address, stranger.address);
      await expect(nominate).to.not.emit(ownable, "OwnershipTransferred");
      expect(await ownable.owner()).to.equal(owner.address);
      expect(await ownable.pendingOwner()).to.equal(stranger.address);

      await expect(ownable.connect(stranger).acceptOwnership())
        .to.emit(ownable, "OwnershipTransferred")
        .withArgs(owner.address, stranger.address);
      expect(await ownable.owner()).to.equal(stranger.address);
      expect(await ownable.pendingOwner()).to.equal(ZERO);

      // the cut key moved with ownership
      const add = await addFacetA(facetA);
      await expect(cut.diamondCut(add, ZERO, "0x"))
        .to.be.revertedWithCustomError(cut, "NotContractOwner")
        .withArgs(owner.address, stranger.address);
      await expect(cut.connect(stranger).diamondCut(add, ZERO, "0x")).to.emit(cut, "DiamondCut");
    });

    it("only the pending owner can accept", async function () {
      const { ownable, owner, stranger } = await networkHelpers.loadFixture(deploySendFixture);
      const [, , other] = await ethers.getSigners();
      await expect(ownable.connect(stranger).acceptOwnership())
        .to.be.revertedWithCustomError(ownable, "NotPendingOwner")
        .withArgs(stranger.address, ZERO);
      await ownable.transferOwnership(stranger.address);
      await expect(ownable.connect(other).acceptOwnership())
        .to.be.revertedWithCustomError(ownable, "NotPendingOwner")
        .withArgs(other.address, stranger.address);
      await expect(ownable.acceptOwnership())
        .to.be.revertedWithCustomError(ownable, "NotPendingOwner")
        .withArgs(owner.address, stranger.address);
      expect(await ownable.owner()).to.equal(owner.address);
    });

    it("only the owner can nominate", async function () {
      const { ownable, owner, stranger } = await networkHelpers.loadFixture(deploySendFixture);
      await expect(ownable.connect(stranger).transferOwnership(stranger.address))
        .to.be.revertedWithCustomError(ownable, "NotContractOwner")
        .withArgs(stranger.address, owner.address);
    });

    it("transferOwnership(address(0)) cancels the nomination instead of renouncing", async function () {
      const { ownable, owner, stranger } = await networkHelpers.loadFixture(deploySendFixture);
      await ownable.transferOwnership(stranger.address);
      await expect(ownable.transferOwnership(ZERO)).to.emit(ownable, "OwnershipTransferStarted").withArgs(owner.address, ZERO);
      expect(await ownable.owner()).to.equal(owner.address);
      expect(await ownable.pendingOwner()).to.equal(ZERO);
      await expect(ownable.connect(stranger).acceptOwnership()).to.be.revertedWithCustomError(ownable, "NotPendingOwner");
    });

    it("renounceOwnership clears the nomination and locks the cut key for good", async function () {
      const { ownable, cut, facetA, owner, stranger } = await networkHelpers.loadFixture(deploySendFixture);
      await ownable.transferOwnership(stranger.address);
      await expect(ownable.connect(stranger).renounceOwnership())
        .to.be.revertedWithCustomError(ownable, "NotContractOwner")
        .withArgs(stranger.address, owner.address);
      await expect(ownable.renounceOwnership()).to.emit(ownable, "OwnershipTransferred").withArgs(owner.address, ZERO);
      expect(await ownable.owner()).to.equal(ZERO);
      expect(await ownable.pendingOwner()).to.equal(ZERO);
      await expect(ownable.connect(stranger).acceptOwnership())
        .to.be.revertedWithCustomError(ownable, "NotPendingOwner")
        .withArgs(stranger.address, ZERO);
      await expect(cut.diamondCut(await addFacetA(facetA), ZERO, "0x"))
        .to.be.revertedWithCustomError(cut, "NotContractOwner")
        .withArgs(owner.address, ZERO);
    });

    it("still advertises ERC-173", async function () {
      const { loupe } = await networkHelpers.loadFixture(deploySendFixture);
      expect(await loupe.supportsInterface(INTERFACE_IDS.ERC173)).to.equal(true);
    });
  });

  describe("helpers", function () {
    it("getSelectors covers every function and honours exclude by name or signature", async function () {
      const { facetA, facetB, diamondLoupeFacet } = await networkHelpers.loadFixture(deploySendFixture);
      const all = getSelectors(facetA.interface);
      expect(all.length).to.equal(facetA.interface.fragments.filter((f) => f.type === "function").length);
      const version = facetA.interface.getFunction("version")!.selector;
      const setValue = facetA.interface.getFunction("setValue")!.selector;
      expect(getSelectors(facetA.interface, ["version"])).to.deep.equal(all.filter((s) => s !== version));
      expect(getSelectors(facetA.interface, ["setValue(uint256)"])).to.deep.equal(all.filter((s) => s !== setValue));
      // supportsInterface (declared on IERC165) is in the facet ABI like any other function
      expect(getSelectors(diamondLoupeFacet.interface)).to.include(INTERFACE_IDS.ERC165);
      // functions a facet only inherits are included too
      const inheriting = await ethers.deployContract("InheritingFacet");
      expect(getSelectors(inheriting.interface)).to.deep.equal(getSelectors(facetB.interface));
      expect(getSelectors(inheriting.interface)).to.include(facetB.interface.getFunction("funcB1")!.selector);
    });
  });

  describe("Ignition module", function () {
    it("honours the owner parameter", async function () {
      const [, stranger] = await ethers.getSigners();
      const { send } = await ignition.deploy(SendModule, {
        parameters: { SendModule: { owner: stranger.address } },
      });
      const ownable = await ethers.getContractAt("OwnershipFacet", await send.getAddress());
      expect(await ownable.owner()).to.equal(stranger.address);
    });

    it("deploys a fully wired diamond", async function () {
      const [deployer] = await ethers.getSigners();
      const { send, diamondCutFacet, diamondLoupeFacet, ownershipFacet } = await ignition.deploy(SendModule);
      const address = await send.getAddress();
      const loupe = await ethers.getContractAt("DiamondLoupeFacet", address);
      const ownable = await ethers.getContractAt("OwnershipFacet", address);

      expect(await loupe.facetAddresses()).to.deep.equal([
        await diamondCutFacet.getAddress(),
        await diamondLoupeFacet.getAddress(),
        await ownershipFacet.getAddress(),
      ]);
      expect(await loupe.supportsInterface(INTERFACE_IDS.DiamondLoupe)).to.equal(true);
      expect(await loupe.supportsInterface(INTERFACE_IDS.DiamondCut)).to.equal(true);
      expect(await ownable.owner()).to.equal(deployer.address);
    });
  });

  describe("selector helpers", function () {
    it("getSelector, removeSelectors and findFacetPosition", async function () {
      const { loupe, diamondLoupeFacet, ownershipFacet } = await networkHelpers.loadFixture(deploySendFixture);
      expect(getSelector("owner()")).to.equal("0x8da5cb5b");
      // the same selectors as OpenZeppelin's Ownable2Step
      expect(getSelector("pendingOwner()")).to.equal("0xe30c3978");
      expect(getSelector("acceptOwnership()")).to.equal("0x79ba5097");
      expect(getSelector("renounceOwnership()")).to.equal("0x715018a6");
      expect(getSelector("diamondCut((address,uint8,bytes4[])[],address,bytes)")).to.equal(INTERFACE_IDS.DiamondCut);
      const all = getSelectors(diamondLoupeFacet.interface);
      const facetsSel = getSelector("facets()");
      expect(all).to.include(facetsSel);
      expect(removeSelectors(all, ["facets()"])).to.not.include(facetsSel);
      expect(removeSelectors(all, ["facets()"]).length).to.equal(all.length - 1);
      const facets = (await loupe.facets()).map((f) => ({ facetAddress: f.facetAddress, functionSelectors: [...f.functionSelectors] }));
      expect(findFacetPosition(facets, await ownershipFacet.getAddress())).to.equal(2);
      expect(findFacetPosition(facets, ZERO)).to.equal(-1);
    });
  });

  describe("upgrade planning", function () {
    const A = "0x" + "a".repeat(40);
    const B = "0x" + "b".repeat(40);
    const D = "0x" + "d".repeat(40);
    const current = [
      { facetAddress: A, functionSelectors: ["0x11111111", "0x22222222", "0x33333333"] },
      { facetAddress: D, functionSelectors: ["0x99999999"] },
    ];

    it("splits selectors into Add, Replace and Remove", function () {
      const cuts = planFacetUpgrade(current, B, ["0x22222222", "0x44444444"], { replaces: A, diamond: D });
      expect(cuts).to.deep.equal([
        { facetAddress: B, action: FacetCutAction.Add, functionSelectors: ["0x44444444"] },
        { facetAddress: B, action: FacetCutAction.Replace, functionSelectors: ["0x22222222"] },
        { facetAddress: ZERO, action: FacetCutAction.Remove, functionSelectors: ["0x11111111", "0x33333333"] },
      ]);
    });

    it("does nothing for selectors the facet already serves and refuses immutable ones", function () {
      expect(planFacetUpgrade(current, A, ["0x11111111"])).to.deep.equal([]);
      expect(() => planFacetUpgrade(current, B, ["0x99999999"], { diamond: D })).to.throw(/immutable/);
    });

    it("upgrades facetA to facetB with one planned cut", async function () {
      const { cut, loupe, address, exampleA, facetA, facetB } = await networkHelpers.loadFixture(deploySendFixture);
      const facetAAddress = await facetA.getAddress();
      const facetBAddress = await facetB.getAddress();
      await cut.diamondCut(
        [{ facetAddress: facetAAddress, action: FacetCutAction.Add, functionSelectors: getSelectors(facetA.interface) }],
        ZERO,
        "0x",
      );
      await exampleA.setValue(3n);

      const current = (await loupe.facets()).map((f) => ({ facetAddress: f.facetAddress, functionSelectors: [...f.functionSelectors] }));
      const cuts = planFacetUpgrade(current, facetBAddress, getSelectors(facetB.interface), { replaces: facetAAddress, diamond: address });
      expect(cuts.map((c) => c.action)).to.deep.equal([FacetCutAction.Add, FacetCutAction.Replace, FacetCutAction.Remove]);
      expect(cuts[0].functionSelectors.length).to.equal(2); // funcB1, funcB2
      expect(cuts[1].functionSelectors.length).to.equal(2); // version, getValue
      expect(cuts[2].functionSelectors.length).to.equal(getSelectors(facetA.interface).length - 2);

      await expect(cut.diamondCut(cuts, ZERO, "0x")).to.emit(cut, "DiamondCut");
      const after = await loupe.facets();
      expect(findFacetPosition(after, facetAAddress)).to.equal(-1);
      expect([...after[findFacetPosition(after, facetBAddress)].functionSelectors].length).to.equal(4);
      expect(await exampleA.version()).to.equal(2n);
      expect(await exampleA.getValue()).to.equal(3n, "state survives the upgrade");
    });
  });

  describe("merged ABI", function () {
    it("keeps every function, event and error once and drops constructors", async function () {
      const { send, diamondCutFacet, diamondLoupeFacet, ownershipFacet } = await networkHelpers.loadFixture(deploySendFixture);
      const abi = mergeAbis([send.interface, diamondCutFacet.interface, diamondLoupeFacet.interface, ownershipFacet.interface]);
      const types = abi.map((f) => f.type);
      expect(types).to.not.include.members(["constructor", "fallback", "receive"]);
      expect(abi.filter((f) => f.type === "function").length).to.equal(7 + 5 + 5); // the cut (diamondCut and its timelock's six), the loupe, the ownership
      const errors = abi.filter((f) => f.type === "error").map((f) => f.name);
      expect(errors).to.include.members(["FunctionNotFound", "OwnerIsZeroAddress", "NotContractOwner", "NotPendingOwner"]);
      const events = abi.filter((f) => f.type === "event").map((f) => f.name);
      expect(events).to.include.members(["OwnershipTransferred", "OwnershipTransferStarted"]);
      expect(errors.filter((n) => n === "NotContractOwner").length).to.equal(1);
      expect(abi.filter((f) => f.type === "event" && f.name === "DiamondCut").length).to.equal(1);
    });

    it("throws when two facets define the same function unless strict is off", async function () {
      const { facetA, facetB } = await networkHelpers.loadFixture(deploySendFixture);
      expect(() => mergeAbis([facetA.interface, facetB.interface])).to.throw(/is defined by ABI #0 and ABI #1/);
      const merged = mergeAbis([facetA.interface, facetB.interface], { strict: false });
      expect(merged.filter((f) => f.type === "function" && f.name === "version").length).to.equal(1);
    });
  });
});
