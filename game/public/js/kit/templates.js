// Facets a player can make without writing code (kit/diamond.js): pick one, fill in a few words and numbers, and the
// kit writes its Solidity. Each keeps its data in the diamond's own storage at an ERC-7201 slot of its own
// ("kit.<world>.<facet>"), so facets never write over each other, and its functions start with its own word, so they
// never clash with the core's (diamondCut, facets, owner …). The owner-only ones ask the diamond's ERC-173 owner().
// Pure: tests compile every template's output.
import { AbiCoder, keccak256, toUtf8Bytes } from "/vendor/ethers.min.js";

/** The ERC-7201 slot of a namespace: keccak256(abi.encode(uint256(keccak256(id)) - 1)) & ~0xff. */
export function erc7201(id) {
  const inner = BigInt(keccak256(toUtf8Bytes(id))) - 1n;
  const outer = BigInt(keccak256(AbiCoder.defaultAbiCoder().encode(["uint256"], [inner])));
  return "0x" + (outer & ~0xffn).toString(16).padStart(64, "0");
}
/** A word that's safe inside a Solidity string literal: letters, digits, spaces and a little punctuation. */
const lit = (v, max = 32) => String(v ?? "").replace(/[^A-Za-z0-9 .,!?'-]/g, "").trim().slice(0, max) || "Points";
const int = (v, lo, hi, def) => {
  const n = Math.floor(Number(v));
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : def;
};
/** A contract name from a world's slug: "pixelpark" + "Counter" → "PixelparkCounterFacet". */
export const facetName = (slug, kind) => `${(slug || "my").replace(/[^a-z]/g, "").replace(/^./, (c) => c.toUpperCase()).slice(0, 20) || "My"}${kind}Facet`;

const HEAD = `// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;
`;
const OWNER = `
interface IKitOwner {
    function owner() external view returns (address);
}
`;
const storage = (ns, fields) => `
    /// @custom:storage-location erc7201:${ns}
    struct Store {
${fields}
    }
    bytes32 private constant SLOT = ${erc7201(ns)};

    function store() private pure returns (Store storage s) {
        bytes32 p = SLOT;
        assembly {
            s.slot := p
        }
    }
`;

export const TEMPLATES = [
  {
    id: "counter",
    name: "Counter",
    about: "A number anyone can bump. Shows how a facet keeps its own data inside the diamond.",
    fields: [{ key: "step", label: "Each bump adds", type: "number", min: 1, max: 1000, def: 1 }],
    source(slug, v) {
      const ns = `kit.${slug}.counter`;
      return `${HEAD}
/// A number anyone can bump by ${int(v.step, 1, 1000, 1)}, kept in the diamond's own storage.
contract ${facetName(slug, "Counter")} {${storage(ns, "        uint256 count;\n        mapping(address => uint256) bumpsBy;")}
    event CounterBumped(address indexed who, uint256 count);

    function counterBump() external {
        Store storage s = store();
        s.count += ${int(v.step, 1, 1000, 1)};
        s.bumpsBy[msg.sender] += 1;
        emit CounterBumped(msg.sender, s.count);
    }

    function counterValue() external view returns (uint256) {
        return store().count;
    }

    function counterBumpsBy(address who) external view returns (uint256) {
        return store().bumpsBy[who];
    }
}
`;
    },
  },
  {
    id: "guestbook",
    name: "Guestbook",
    about: "Visitors sign it with a short message, kept on chain for anyone to read.",
    fields: [{ key: "max", label: "Longest message (bytes)", type: "number", min: 10, max: 280, def: 140 }],
    source(slug, v) {
      const max = int(v.max, 10, 280, 140);
      return `${HEAD}
/// A guestbook: anyone signs it once a day with a message of up to ${max} bytes.
contract ${facetName(slug, "Guestbook")} {${storage(`kit.${slug}.guestbook`, "        Entry[] entries;\n        mapping(address => uint64) lastAt;")}
    struct Entry {
        address who;
        uint64 at;
        string message;
    }

    event GuestbookSigned(address indexed who, uint256 index);
    error GuestbookTooLong(uint256 length);
    error GuestbookOncePerDay(uint64 nextAt);

    function guestbookSign(string calldata message) external {
        if (bytes(message).length == 0 || bytes(message).length > ${max}) revert GuestbookTooLong(bytes(message).length);
        Store storage s = store();
        uint64 next = s.lastAt[msg.sender] + 1 days;
        if (s.lastAt[msg.sender] != 0 && block.timestamp < next) revert GuestbookOncePerDay(next);
        s.lastAt[msg.sender] = uint64(block.timestamp);
        s.entries.push(Entry(msg.sender, uint64(block.timestamp), message));
        emit GuestbookSigned(msg.sender, s.entries.length - 1);
    }

    function guestbookCount() external view returns (uint256) {
        return store().entries.length;
    }

    function guestbookEntry(uint256 index) external view returns (address who, uint64 at, string memory message) {
        Entry storage e = store().entries[index];
        return (e.who, e.at, e.message);
    }
}
`;
    },
  },
  {
    id: "points",
    name: "Points",
    about: "Points the diamond's owner gives out (a quest's prize, say). Only the owner can award them.",
    fields: [{ key: "label", label: "What the points are called", type: "text", max: 24, def: "Points" }],
    source(slug, v) {
      return `${HEAD}${OWNER}
/// ${lit(v.label, 24)}: the diamond's owner awards them; anyone reads them.
contract ${facetName(slug, "Points")} {${storage(`kit.${slug}.points`, "        mapping(address => uint256) balance;\n        uint256 total;")}
    event PointsAwarded(address indexed to, uint256 amount);
    error PointsOnlyOwner();

    function pointsAward(address to, uint256 amount) external {
        if (msg.sender != IKitOwner(address(this)).owner()) revert PointsOnlyOwner();
        Store storage s = store();
        s.balance[to] += amount;
        s.total += amount;
        emit PointsAwarded(to, amount);
    }

    function pointsOf(address who) external view returns (uint256) {
        return store().balance[who];
    }

    function pointsTotal() external view returns (uint256) {
        return store().total;
    }

    function pointsName() external pure returns (string memory) {
        return "${lit(v.label, 24)}";
    }
}
`;
    },
  },
  {
    id: "stamps",
    name: "Quest stamps",
    about: "A stamp card: visitors collect each stamp once (a world's quest, on chain).",
    fields: [{ key: "n", label: "How many stamps", type: "number", min: 1, max: 32, def: 5 }],
    source(slug, v) {
      const n = int(v.n, 1, 32, 5);
      return `${HEAD}
/// A card of ${n} stamps: each visitor collects each one once.
contract ${facetName(slug, "Stamps")} {${storage(`kit.${slug}.stamps`, "        mapping(address => uint256) card;\n        uint256 collected;")}
    event StampCollected(address indexed who, uint8 stamp);
    error StampUnknown(uint8 stamp);
    error StampAlready(uint8 stamp);

    function stampsCollect(uint8 stamp) external {
        if (stamp >= ${n}) revert StampUnknown(stamp);
        Store storage s = store();
        uint256 bit = uint256(1) << stamp;
        if (s.card[msg.sender] & bit != 0) revert StampAlready(stamp);
        s.card[msg.sender] |= bit;
        s.collected += 1;
        emit StampCollected(msg.sender, stamp);
    }

    function stampsOf(address who) external view returns (uint256) {
        return store().card[who];
    }

    function stampsCount() external pure returns (uint8) {
        return ${n};
    }
}
`;
    },
  },
];
export const templateById = (id) => TEMPLATES.find((t) => t.id === id) ?? null;
/**
 * Each template's functions as its code has them (kit-diamond.test.mjs compiles every template and compares). The
 * Diamond Hall offers a visitor only these (and the Lab gem's), never ABI text a world brings: what a visitor's click
 * signs is always one of the kit's own functions.
 */
export const TEMPLATE_SIGS = {
  counter: ["function counterBump()", "function counterValue() view returns (uint256)", "function counterBumpsBy(address who) view returns (uint256)"],
  guestbook: ["function guestbookSign(string message)", "function guestbookCount() view returns (uint256)", "function guestbookEntry(uint256 index) view returns (address who, uint64 at, string message)"],
  points: ["function pointsAward(address to, uint256 amount)", "function pointsOf(address who) view returns (uint256)", "function pointsTotal() view returns (uint256)", "function pointsName() pure returns (string)"],
  stamps: ["function stampsCollect(uint8 stamp)", "function stampsOf(address who) view returns (uint256)", "function stampsCount() pure returns (uint8)"],
};
/** "Your own Solidity" starts from this: a greeting the owner sets, at a slot of its own, its functions all "my…". */
export const starterSource = (slug) => `${HEAD}${OWNER}
/// Your own facet: rename it, change it, add functions. Its data lives at an ERC-7201 slot of its own, and its
/// functions start with "my", so they never clash with the core's or a template's.
contract MyFacet {${storage(`kit.${slug}.my`, "        string greeting;")}
    error MyOnlyOwner();

    function myGreeting() external view returns (string memory) {
        string memory g = store().greeting;
        return bytes(g).length == 0 ? "gm from my world" : g;
    }

    function mySetGreeting(string calldata greeting) external {
        if (msg.sender != IKitOwner(address(this)).owner()) revert MyOnlyOwner();
        require(bytes(greeting).length <= 80, "80 bytes at most");
        store().greeting = greeting;
    }
}
`;
