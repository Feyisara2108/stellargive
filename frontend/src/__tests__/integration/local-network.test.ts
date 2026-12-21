/**
 * Live integration suite against a local Stellar Quickstart node.
 *
 * Skipped unless RUN_LOCAL_STELLAR=1. Requires:
 *   - docker compose up -d stellar  (RPC at NEXT_PUBLIC_SOROBAN_RPC_URL)
 *   - NEXT_PUBLIC_CONTRACT_ID set to a freshly deployed contract
 *   - Friendbot reachable at FRIENDBOT_URL (default http://localhost:8000/friendbot)
 *
 * See docs/TESTING.md and scripts/deploy-local.sh.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Address, nativeToScVal } from "@stellar/stellar-sdk";
import {
  cancelCampaign,
  claimRefund,
  createCampaign,
  donate,
  fundAccount,
  getCampaign,
  getEvents,
  getSACBalance,
  initializeContract,
  Keypair,
  MIN_DONATION_STROOPS,
  nativeTokenContractId,
  pauseContract,
  refundExpired,
  unpauseContract,
  waitForRpc,
} from "./helpers";
import {
  CONTRACT_ID,
  getCampaignsByCreator,
  getCampaignsPage,
  getDonorContribution,
  getOwner,
  getPlatformConfig,
  getTopDonors,
  getTotalCampaigns,
  RPC_URL,
  server,
  submitTransactionWithKeypair,
} from "@/lib/soroban";
import { getCampaignId, getEventField, getEventPayload } from "@/lib/eventData";
import {
  CONTRACT_ERROR_CODES,
  getContractErrorCode,
  mapTransactionError,
} from "@/lib/contractErrors";

const RUN = process.env.RUN_LOCAL_STELLAR === "1";

// One admin for the whole file. The contract can only be initialized once, so a second
// suite that made its own admin would not be the contract's admin and admin-only calls
// such as pause would fail. Created lazily inside beforeAll: describe.skipIf still
// evaluates suite bodies, and jsdom's crypto breaks Keypair.random() in the unit run.
let contractAdmin: Keypair | undefined;

async function setUpContractAdmin(): Promise<Keypair> {
  if (!contractAdmin) {
    const admin = Keypair.random();
    await fundAccount(admin.publicKey());
    await initializeContract(admin);
    contractAdmin = admin;
  }
  return contractAdmin;
}


describe.skipIf(!RUN)("campaign read helpers on local network", () => {
  let admin: Keypair;

  beforeAll(async () => {
    await waitForRpc();
    admin = await setUpContractAdmin();
  }, 180_000);

  it("reads creator campaigns, paged campaigns, totals, owner and platform config", async () => {
    const creator = Keypair.random();
    await fundAccount(creator.publicKey());

    const beforeTotal = await getTotalCampaigns();
    const titleA = `Read Helper Campaign A ${Date.now()}`;
    const titleB = `Read Helper Campaign B ${Date.now() + 1}`;
    const idA = await createCampaign(creator, { title: titleA, targetAmount: 50_000_000_000n });
    const idB = await createCampaign(creator, { title: titleB, targetAmount: 60_000_000_000n });

    const byCreator = await getCampaignsByCreator(creator.publicKey());
    expect(byCreator.map((c) => c.id)).toEqual(expect.arrayContaining([idA, idB]));
    const created = byCreator.filter((c) => c.id === idA || c.id === idB);
    expect(created).toHaveLength(2);
    expect(created.map((c) => c.title).sort()).toEqual([titleA, titleB].sort());
    expect(created.every((c) => c.status === "Active")).toBe(true);
    expect(created.every((c) => c.creator === creator.publicKey())).toBe(true);

    const afterTotal = await getTotalCampaigns();
    expect(afterTotal).toBe(beforeTotal + 2n);

    const page1 = await getCampaignsPage(Number(beforeTotal), 1);
    expect(page1.campaigns).toHaveLength(1);
    expect(page1.campaigns[0].id).toBe(idA);
    expect(page1.hasMore).toBe(true);
    expect(page1.nextOffset).toBe(Number(beforeTotal) + 1);

    const page2 = await getCampaignsPage(page1.nextOffset, 1);
    expect(page2.campaigns).toHaveLength(1);
    expect(page2.campaigns[0].id).toBe(idB);
    expect(page2.nextOffset).toBe(Number(beforeTotal) + 2);

    const owner = await getOwner();
    expect(owner).toBe(admin.publicKey());
    const config = await getPlatformConfig();
    expect(config.owner).toBe(admin.publicKey());
    expect(config.totalCampaigns).toBe(afterTotal);
  }, 240_000);

  it("reads top donors and donor contributions from real contract state", async () => {
    const creator = Keypair.random();
    const donorA = Keypair.random();
    const donorB = Keypair.random();
    await fundAccount(creator.publicKey());
    await fundAccount(donorA.publicKey());
    await fundAccount(donorB.publicKey());

    const campaignId = await createCampaign(creator, {
      title: "Donor Read Helpers Campaign",
      targetAmount: 100_000_000_000n,
    });

    const small = MIN_DONATION_STROOPS;
    const large = MIN_DONATION_STROOPS * 2n;
    await donate(donorA, campaignId, small);
    await donate(donorB, campaignId, large);

    const topDonors = await getTopDonors(campaignId);
    expect(topDonors[0]).toMatchObject({ address: donorB.publicKey(), amount: large });
    expect(topDonors[1]).toMatchObject({ address: donorA.publicKey(), amount: small });

    expect(await getDonorContribution(campaignId, donorA.publicKey())).toBe(small);
    expect(await getDonorContribution(campaignId, donorB.publicKey())).toBe(large);
  }, 240_000);
});

describe.skipIf(!RUN)("donor caps and multi-beneficiary payouts on local network", () => {
  let admin: Keypair;

  beforeAll(async () => {
    await waitForRpc();
    admin = await setUpContractAdmin();
  }, 180_000);

  it("enforces max_per_donor and rejects donations above the cap", async () => {
    const creator = Keypair.random();
    const donor = Keypair.random();
    await fundAccount(creator.publicKey());
    await fundAccount(donor.publicKey());

    const cap = MIN_DONATION_STROOPS;
    const campaignId = await createCampaign(creator, {
      title: "Capped Campaign",
      targetAmount: 100_000_000_000n,
      maxPerDonor: cap,
    });

    await donate(donor, campaignId, cap);
    const before = await getCampaign(campaignId);

    let err: unknown;
    try {
      await donate(donor, campaignId, 1_000_000n);
    } catch (e) {
      err = e;
    }
    expect(err).toBeDefined();
    expect(getContractErrorCode(err)).toBe(CONTRACT_ERROR_CODES.ExceedsDonorCap);
    expect(mapTransactionError(err)).toBe(
      "This donation exceeds the campaign's maximum per donor. Try a smaller amount.",
    );

    const after = await getCampaign(campaignId);
    expect(after.raised_amount).toBe(before.raised_amount);
  }, 240_000);

  it("splits payouts across beneficiaries by basis points and allows claim", async () => {
    const creator = Keypair.random();
    const donor = Keypair.random();
    const beneficiaryA = Keypair.random();
    const beneficiaryB = Keypair.random();
    await fundAccount(creator.publicKey());
    await fundAccount(donor.publicKey());
    await fundAccount(beneficiaryA.publicKey());
    await fundAccount(beneficiaryB.publicKey());

    const target = 10_000_000n;
    const campaignId = await createCampaign(creator, {
      title: "Split Payout Campaign",
      targetAmount: target,
      beneficiaries: [
        [beneficiaryA.publicKey(), 7000],
        [beneficiaryB.publicKey(), 3000],
      ],
    });

    const token = nativeTokenContractId();
    const beforeA = await getSACBalance(token, beneficiaryA.publicKey());
    const beforeB = await getSACBalance(token, beneficiaryB.publicKey());

    await donate(donor, campaignId, target);

    const afterA = await getSACBalance(token, beneficiaryA.publicKey());
    const afterB = await getSACBalance(token, beneficiaryB.publicKey());
    // target 10_000_000, platform fee 1% = 100_000, distributable 9_900_000
    // 70% = 6_930_000, 30% = 2_970_000
    expect(afterA - beforeA).toBe(6_930_000n);
    expect(afterB - beforeB).toBe(2_970_000n);

    const campaign = await getCampaign(campaignId);
    expect(campaign.status).toBe("Claimed");
  }, 240_000);

  it("rejects campaigns whose beneficiary shares do not total 10000", async () => {
    const creator = Keypair.random();
    const beneficiaryA = Keypair.random();
    const beneficiaryB = Keypair.random();
    await fundAccount(creator.publicKey());
    await fundAccount(beneficiaryA.publicKey());
    await fundAccount(beneficiaryB.publicKey());

    let err: unknown;
    try {
      await createCampaign(creator, {
        title: "Bad Shares Campaign",
        targetAmount: 10_000_000n,
        beneficiaries: [
          [beneficiaryA.publicKey(), 5000],
          [beneficiaryB.publicKey(), 4000],
        ],
      });
    } catch (e) {
      err = e;
    }
    expect(err).toBeDefined();
    expect(getContractErrorCode(err)).toBe(CONTRACT_ERROR_CODES.InvalidShares);
    expect(mapTransactionError(err)).toBe("Beneficiary shares must add up to exactly 100%.");
  }, 180_000);
});
describe.skipIf(!RUN)("local Stellar network integration", () => {
  let admin: Keypair;
  let donor: Keypair;
  let campaignId: bigint;

  beforeAll(async () => {
    // Keypairs must be created inside beforeAll — `describe.skipIf` still
    // evaluates the suite body during collection, and jsdom's crypto breaks
    // Keypair.random() when the suite is skipped in the default unit run.
    donor = Keypair.random();

    expect(CONTRACT_ID, "NEXT_PUBLIC_CONTRACT_ID must be set").toBeTruthy();
    expect(RPC_URL).toMatch(/localhost|127\.0\.0\.1/);

    await waitForRpc();
    admin = await setUpContractAdmin();
    await fundAccount(donor.publicKey());
  }, 180_000);

  it("creates a campaign through lib/soroban submit path", async () => {
    campaignId = await createCampaign(admin, {
      title: "Local Integration Campaign",
      targetAmount: 50_000_000_000n,
    });
    expect(campaignId).toBeGreaterThan(0n);

    const campaign = await getCampaign(campaignId);
    expect(campaign.title).toBe("Local Integration Campaign");
    expect(campaign.status).toBe("Active");
    expect(campaign.creator).toBe(admin.publicKey());
  }, 120_000);

  it("rejects donations below the on-chain minimum", async () => {
    await expect(donate(donor, campaignId, MIN_DONATION_STROOPS - 1n)).rejects.toThrow();
  }, 120_000);

  it("donates at or above the minimum and raises the campaign", async () => {
    const before = await getCampaign(campaignId);
    await donate(donor, campaignId, MIN_DONATION_STROOPS, "integration hello");
    const after = await getCampaign(campaignId);
    expect(after.raised_amount).toBe(before.raised_amount + MIN_DONATION_STROOPS);
  }, 120_000);

  it("reads struct-shaped donation events via getEvents", async () => {
    // Give the RPC a moment to index the donation event.
    await new Promise((r) => setTimeout(r, 3000));

    const events = await getEvents(50);
    const donation = events.find(
      (e) =>
        e.topic === "received" &&
        getCampaignId(e) === campaignId.toString() &&
        getEventField(e, "donor") === donor.publicKey(),
    );

    expect(donation, "expected a DonationEvent for the test donation").toBeTruthy();
    const payload = getEventPayload(donation!);
    expect(payload).not.toBeNull();
    expect(Array.isArray(payload)).toBe(false);
    expect(payload).toMatchObject({
      campaign_id: campaignId,
      donor: donor.publicKey(),
      amount: MIN_DONATION_STROOPS,
    });
    expect(payload!.accepted_token).toBeTruthy();
  }, 120_000);

  it("cancels and refunds through claim_refund", async () => {
    const refundCampaignId = await createCampaign(admin, {
      title: "Refund Integration Campaign",
    });
    await donate(donor, refundCampaignId, MIN_DONATION_STROOPS);
    await cancelCampaign(admin, refundCampaignId);

    const refunded = await claimRefund(donor, refundCampaignId);
    expect(refunded).toBe(MIN_DONATION_STROOPS);

    const cancelled = await getCampaign(refundCampaignId);
    expect(cancelled.status).toBe("Cancelled");
  }, 180_000);

  it("auto-claims a campaign when a donation reaches the target", async () => {
    // donate() pays out to the beneficiaries in the same transaction once the goal is
    // reached (see the auto-claim branch in the contract's donate), so the campaign goes
    // straight to Claimed and claim_funds is never needed for a fully funded campaign.
    const target = 10_000_000n;
    const fundedId = await createCampaign(admin, {
      title: "Claim Integration Campaign",
      targetAmount: target,
    });
    await donate(donor, fundedId, target);

    const after = await getCampaign(fundedId);
    expect(after.status).toBe("Claimed");
    expect(after.raised_amount).toBe(0n);

    // Give the RPC a moment to index the claim event.
    await new Promise((r) => setTimeout(r, 3000));
    const events = await getEvents(50);
    const claimEvent = events.find(
      (e) => e.topic === "autoclaimed" && getCampaignId(e) === fundedId.toString(),
    );
    expect(claimEvent, "expected an autoclaimed event for the funded campaign").toBeTruthy();
    expect(getEventPayload(claimEvent!)).not.toBeNull();
  }, 180_000);

  it("rejects claim_funds when campaign is Active and below target before deadline", async () => {
    const activeId = await createCampaign(admin, {
      title: "Unmet Target Campaign",
      targetAmount: 50_000_000_000n,
      deadline: BigInt(Math.floor(Date.now() / 1000) + 7 * 24 * 60 * 60),
    });
    await donate(donor, activeId, MIN_DONATION_STROOPS);

    let error: unknown;
    try {
      await submitTransactionWithKeypair(admin, "claim_funds", [
        new Address(admin.publicKey()).toScVal(),
        nativeToScVal(activeId, { type: "u64" }),
      ]);
    } catch (err) {
      error = err;
    }
    expect(error).toBeDefined();
    expect(getContractErrorCode(error)).toBe(CONTRACT_ERROR_CODES.ClaimNotAllowed);
    expect(mapTransactionError(error)).toBe("Campaign funds cannot be claimed yet.");
  }, 180_000);

  it("rejects claim_funds signed by an unauthorized keypair", async () => {
    const unauthorized = Keypair.random();
    await fundAccount(unauthorized.publicKey());

    // Fund it only partly: a full-target donation auto-claims, and claim_funds then
    // returns AlreadyClaimed before it ever checks who the caller is.
    const fundedId = await createCampaign(admin, {
      title: "Unauthorized Claim Campaign",
      targetAmount: 50_000_000_000n,
    });
    await donate(donor, fundedId, MIN_DONATION_STROOPS);

    let error: unknown;
    try {
      await submitTransactionWithKeypair(unauthorized, "claim_funds", [
        new Address(unauthorized.publicKey()).toScVal(),
        nativeToScVal(fundedId, { type: "u64" }),
      ]);
    } catch (err) {
      error = err;
    }
    expect(error).toBeDefined();
    expect(getContractErrorCode(error)).toBe(CONTRACT_ERROR_CODES.Unauthorized);
    expect(mapTransactionError(error)).toBe("You are not authorized to perform this action.");
  }, 180_000);

  it("rejects a second claim_funds on an already claimed campaign", async () => {
    const target = 10_000_000n;
    const fundedId = await createCampaign(admin, {
      title: "Already Claimed Campaign",
      targetAmount: target,
    });
    // Reaching the target auto-claims, so the explicit claim below is the second one.
    await donate(donor, fundedId, target);
    expect((await getCampaign(fundedId)).status).toBe("Claimed");

    let error: unknown;
    try {
      await submitTransactionWithKeypair(admin, "claim_funds", [
        new Address(admin.publicKey()).toScVal(),
        nativeToScVal(fundedId, { type: "u64" }),
      ]);
    } catch (err) {
      error = err;
    }
    expect(error).toBeDefined();
    expect(getContractErrorCode(error)).toBe(CONTRACT_ERROR_CODES.AlreadyClaimed);
    expect(mapTransactionError(error)).toBe("The campaign funds have already been claimed.");
  }, 180_000);

  it("rejects cancel_campaign by non-creator and on an already cancelled campaign", async () => {
    const cancelId = await createCampaign(admin, {
      title: "Cancel Rejection Campaign",
    });

    // Non-creator attempt
    let unauthorizedError: unknown;
    try {
      await submitTransactionWithKeypair(donor, "cancel_campaign", [
        nativeToScVal(cancelId, { type: "u64" }),
      ]);
    } catch (err) {
      unauthorizedError = err;
    }
    expect(unauthorizedError).toBeDefined();
    // cancel_campaign gates on the creator's require_auth, which the network rejects
    // before the contract can return ContractError::Unauthorized.
    expect(getContractErrorCode(unauthorizedError)).toBeNull();
    expect((await getCampaign(cancelId)).status).toBe("Active");

    // Cancel properly by creator
    await submitTransactionWithKeypair(admin, "cancel_campaign", [
      nativeToScVal(cancelId, { type: "u64" }),
    ]);

    // Second cancel attempt on already cancelled campaign
    let inactiveError: unknown;
    try {
      await submitTransactionWithKeypair(admin, "cancel_campaign", [
        nativeToScVal(cancelId, { type: "u64" }),
      ]);
    } catch (err) {
      inactiveError = err;
    }
    expect(inactiveError).toBeDefined();
    expect(getContractErrorCode(inactiveError)).toBe(CONTRACT_ERROR_CODES.CampaignNotActive);
    expect(mapTransactionError(inactiveError)).toBe(
      "This campaign is no longer accepting donations.",
    );
  }, 180_000);

  it("refunds an expired campaign after deadline has passed", async () => {
    const latestLedger = await server.getLatestLedger();
    const currentLedgerTime = Number(latestLedger.closeTime) || Math.floor(Date.now() / 1000);
    const deadline = BigInt(currentLedgerTime + 20);
    const target = 100_000_000n;

    const expiredCampaignId = await createCampaign(admin, {
      title: "Expired Refund Campaign",
      targetAmount: target,
      deadline,
    });

    await donate(donor, expiredCampaignId, MIN_DONATION_STROOPS);

    // Assert refund rejects while campaign is still active (RefundNotAllowed, code 34)
    let activeRefundErr: unknown;
    try {
      await refundExpired(donor, expiredCampaignId);
    } catch (err) {
      activeRefundErr = err;
    }
    expect(activeRefundErr).toBeDefined();
    expect(getContractErrorCode(activeRefundErr)).toBe(CONTRACT_ERROR_CODES.RefundNotAllowed);
    expect(mapTransactionError(activeRefundErr)).toBe(
      "A refund is not available for this campaign yet.",
    );

    // Poll getLatestLedger close time until ledger time is past the deadline
    const pollStart = Date.now();
    while (Date.now() - pollStart < 120_000) {
      const latest = await server.getLatestLedger();
      const closeTime = BigInt(latest.closeTime);
      if (closeTime > deadline) {
        break;
      }
      await new Promise((r) => setTimeout(r, 1000));
    }

    const beforeRefund = await getCampaign(expiredCampaignId);
    expect(beforeRefund.raised_amount).toBe(MIN_DONATION_STROOPS);

    // Call refund
    await refundExpired(donor, expiredCampaignId);

    // Assert campaign's raised_amount drops by donated amount
    const afterRefund = await getCampaign(expiredCampaignId);
    expect(afterRefund.raised_amount).toBe(beforeRefund.raised_amount - MIN_DONATION_STROOPS);

    // Assert second refund by same donor rejects
    let secondRefundErr: unknown;
    try {
      await refundExpired(donor, expiredCampaignId);
    } catch (err) {
      secondRefundErr = err;
    }
    expect(secondRefundErr).toBeDefined();
    expect([CONTRACT_ERROR_CODES.NothingToClaim, CONTRACT_ERROR_CODES.NothingToRefund]).toContain(
      getContractErrorCode(secondRefundErr),
    );
  }, 240_000);
});

describe.skipIf(!RUN)("contract pause and unpause", () => {
  let admin: Keypair;
  let donor: Keypair;
  let campaignId: bigint;

  beforeAll(async () => {
    donor = Keypair.random();

    await waitForRpc();
    admin = await setUpContractAdmin();
    await fundAccount(donor.publicKey());

    campaignId = await createCampaign(admin, {
      title: "Pause Integration Campaign",
      targetAmount: 50_000_000_000n,
    });
  }, 180_000);

  afterAll(async () => {
    try {
      await unpauseContract(admin);
    } catch {
      // Contract may already be unpaused
    }
  }, 60_000);

  it("rejects pause when signed by non-admin", async () => {
    await expect(pauseContract(donor)).rejects.toThrow();
  }, 120_000);

  it("pauses contract, asserts createCampaign and donate reject with mapped error, then unpauses and verifies donation", async () => {
    await pauseContract(admin);

    try {
      let donateError: unknown;
      try {
        await donate(donor, campaignId, MIN_DONATION_STROOPS);
      } catch (err) {
        donateError = err;
      }
      expect(donateError).toBeDefined();
      expect(getContractErrorCode(donateError)).toBe(CONTRACT_ERROR_CODES.ContractPaused);
      expect(mapTransactionError(donateError)).toBe(
        "The contract is temporarily paused. Please try again later.",
      );

      let createError: unknown;
      try {
        await createCampaign(admin, { title: "Paused Campaign Attempt" });
      } catch (err) {
        createError = err;
      }
      expect(createError).toBeDefined();
      expect(getContractErrorCode(createError)).toBe(CONTRACT_ERROR_CODES.ContractPaused);
      expect(mapTransactionError(createError)).toBe(
        "The contract is temporarily paused. Please try again later.",
      );
    } finally {
      await unpauseContract(admin);
    }

    // After unpause, assert a donation succeeds again
    const before = await getCampaign(campaignId);
    await donate(donor, campaignId, MIN_DONATION_STROOPS);
    const after = await getCampaign(campaignId);
    expect(after.raised_amount).toBe(before.raised_amount + MIN_DONATION_STROOPS);
  }, 180_000);
});
