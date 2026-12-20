//! Tests for refund vs claim_refund status guards and negative paths (#525).
//!
//! Covers:
//! - `refund` rejects Active/Funded/Cancelled campaigns with RefundNotAllowed
//! - `refund` succeeds only when expired below target
//! - `claim_refund` rejects non-cancelled campaign with CampaignNotCancelled
//! - `claim_refund` rejects zeroed donor with NothingToRefund
//! - Double-refund protection: calling either twice errors
//! - `claim_refund` surfaces RefundTransferFailed when the escrow cannot pay,
//!   and rolls the contribution back so the refund stays claimable (#1151)

mod helpers;

use helpers::{
    create_default_campaign, expected_platform_fee, register_and_setup, set_timestamp, single_ben,
};
use soroban_sdk::testutils::Address as _;
use soroban_sdk::{symbol_short, Address, String};
use stellar_give::{CampaignStatus, ContractError};

// ── refund: status guards ──────────────────────────────────────────────────

#[test]
fn test_refund_rejects_active_campaign() {
    let (env, client, creator, beneficiary, donor, _admin, token_client, _) = register_and_setup();
    set_timestamp(&env, 1_000);

    let campaign_id = create_default_campaign(
        &env,
        &client,
        &creator,
        &beneficiary,
        &token_client.address,
        5_000,
    );
    client.donate(&donor, &campaign_id, &1_000_000, &false, &None);

    let result = client.try_refund(&campaign_id, &donor);
    assert_eq!(
        result,
        Err(Ok(ContractError::RefundNotAllowed)),
        "refund must reject Active campaign"
    );
}

#[test]
fn test_refund_rejects_funded_campaign() {
    let (env, client, creator, beneficiary, donor, _admin, token_client, _) = register_and_setup();
    set_timestamp(&env, 1_000);

    // Create campaign with high target that won't auto-claim
    let bens = single_ben(&env, &beneficiary);
    let campaign_id = client.create_campaign(
        &creator,
        &bens,
        &String::from_str(&env, "High Target"),
        &String::from_str(&env, "A test campaign description."),
        &String::from_str(&env, "https://example.com/meta"),
        &symbol_short!("relief"),
        &100_000_000_i128,
        &5_000_u64,
        &token_client.address,
        &None,
    );
    // Donate enough to reach target
    client.donate(&donor, &campaign_id, &100_000_000, &false, &None);

    let campaign = client.get_campaign(&campaign_id);
    assert_eq!(campaign.status, CampaignStatus::Claimed);

    let result = client.try_refund(&campaign_id, &donor);
    assert_eq!(
        result,
        Err(Ok(ContractError::RefundNotAllowed)),
        "refund must reject Claimed (auto-claimed) campaign"
    );
}

#[test]
fn test_refund_rejects_cancelled_campaign() {
    let (env, client, creator, beneficiary, donor, _admin, token_client, _) = register_and_setup();
    set_timestamp(&env, 1_000);

    let campaign_id = create_default_campaign(
        &env,
        &client,
        &creator,
        &beneficiary,
        &token_client.address,
        5_000,
    );
    client.donate(&donor, &campaign_id, &1_000_000, &false, &None);
    client.cancel_campaign(&campaign_id);

    let campaign = client.get_campaign(&campaign_id);
    assert_eq!(campaign.status, CampaignStatus::Cancelled);

    let result = client.try_refund(&campaign_id, &donor);
    assert_eq!(
        result,
        Err(Ok(ContractError::RefundNotAllowed)),
        "refund must reject Cancelled campaign (use claim_refund instead)"
    );
}

#[test]
fn test_refund_succeeds_only_when_expired_below_target() {
    let (env, client, creator, beneficiary, donor, _admin, token_client, _) = register_and_setup();
    set_timestamp(&env, 1_000);

    let campaign_id = create_default_campaign(
        &env,
        &client,
        &creator,
        &beneficiary,
        &token_client.address,
        2_000,
    );
    client.donate(&donor, &campaign_id, &5_000_000, &false, &None);

    // Advance past deadline — campaign becomes Expired
    set_timestamp(&env, 3_000);

    let campaign = client.get_campaign(&campaign_id);
    assert_eq!(campaign.status, CampaignStatus::Expired);
    assert!(campaign.raised_amount < campaign.target_amount);

    let result = client.try_refund(&campaign_id, &donor);
    assert!(
        result.is_ok(),
        "refund must succeed for expired below-target campaign"
    );
}

// ── claim_refund: status guards ────────────────────────────────────────────

#[test]
fn test_claim_refund_rejects_non_cancelled_campaign() {
    let (env, client, creator, beneficiary, donor, _admin, token_client, _) = register_and_setup();
    set_timestamp(&env, 1_000);

    let campaign_id = create_default_campaign(
        &env,
        &client,
        &creator,
        &beneficiary,
        &token_client.address,
        5_000,
    );
    client.donate(&donor, &campaign_id, &1_000_000, &false, &None);

    // Campaign is Active, not Cancelled
    let result = client.try_claim_refund(&donor, &campaign_id);
    assert_eq!(
        result,
        Err(Ok(ContractError::CampaignNotCancelled)),
        "claim_refund must reject non-cancelled campaign"
    );
}

#[test]
fn test_claim_refund_rejects_expired_campaign() {
    let (env, client, creator, beneficiary, donor, _admin, token_client, _) = register_and_setup();
    set_timestamp(&env, 1_000);

    let campaign_id = create_default_campaign(
        &env,
        &client,
        &creator,
        &beneficiary,
        &token_client.address,
        2_000,
    );
    client.donate(&donor, &campaign_id, &1_000_000, &false, &None);

    // Advance past deadline — Expired, not Cancelled
    set_timestamp(&env, 3_000);

    let result = client.try_claim_refund(&donor, &campaign_id);
    assert_eq!(
        result,
        Err(Ok(ContractError::CampaignNotCancelled)),
        "claim_refund must reject Expired campaign"
    );
}

#[test]
fn test_claim_refund_rejects_zeroed_donor() {
    let (env, client, creator, beneficiary, donor, _admin, token_client, _) = register_and_setup();
    set_timestamp(&env, 1_000);

    let campaign_id = create_default_campaign(
        &env,
        &client,
        &creator,
        &beneficiary,
        &token_client.address,
        2_000,
    );

    // Cancel campaign without any donations
    client.cancel_campaign(&campaign_id);

    let result = client.try_claim_refund(&donor, &campaign_id);
    assert_eq!(
        result,
        Err(Ok(ContractError::NothingToRefund)),
        "claim_refund must reject donor with zero contribution"
    );
}

// ── double-refund protection ───────────────────────────────────────────────

#[test]
fn test_refund_double_call_errors() {
    let (env, client, creator, beneficiary, donor, _admin, token_client, _) = register_and_setup();
    set_timestamp(&env, 1_000);

    let campaign_id = create_default_campaign(
        &env,
        &client,
        &creator,
        &beneficiary,
        &token_client.address,
        2_000,
    );
    client.donate(&donor, &campaign_id, &5_000_000, &false, &None);

    set_timestamp(&env, 3_000);

    // First refund succeeds
    let result = client.try_refund(&campaign_id, &donor);
    assert!(result.is_ok(), "first refund must succeed");

    // Second refund fails — contribution is zeroed
    let result = client.try_refund(&campaign_id, &donor);
    assert_eq!(
        result,
        Err(Ok(ContractError::NothingToRefund)),
        "second refund must error (no double payout)"
    );
}

#[test]
fn test_claim_refund_double_call_errors() {
    let (env, client, creator, beneficiary, donor, _admin, token_client, _) = register_and_setup();
    set_timestamp(&env, 1_000);

    let campaign_id = create_default_campaign(
        &env,
        &client,
        &creator,
        &beneficiary,
        &token_client.address,
        2_000,
    );
    client.donate(&donor, &campaign_id, &5_000_000, &false, &None);
    client.cancel_campaign(&campaign_id);

    // First claim_refund succeeds
    let result = client.try_claim_refund(&donor, &campaign_id);
    assert!(result.is_ok(), "first claim_refund must succeed");

    // Second claim_refund fails — contribution is zeroed
    let result = client.try_claim_refund(&donor, &campaign_id);
    assert_eq!(
        result,
        Err(Ok(ContractError::NothingToRefund)),
        "second claim_refund must error (no double payout)"
    );
}

#[test]
fn test_refund_clears_raised_amount() {
    let (env, client, creator, beneficiary, donor, _admin, token_client, _) = register_and_setup();
    set_timestamp(&env, 1_000);

    let campaign_id = create_default_campaign(
        &env,
        &client,
        &creator,
        &beneficiary,
        &token_client.address,
        2_000,
    );
    let donation = 5_000_000_i128;
    client.donate(&donor, &campaign_id, &donation, &false, &None);

    let c_before = client.get_campaign(&campaign_id);
    assert_eq!(c_before.raised_amount, donation);

    set_timestamp(&env, 3_000);
    client.refund(&campaign_id, &donor);

    let c_after = client.get_campaign(&campaign_id);
    assert_eq!(
        c_after.raised_amount, 0,
        "raised_amount must be zeroed after refund"
    );
}

#[test]
fn test_refund_then_claim_settles_remaining_contributions() {
    let (env, client, creator, beneficiary, donor1, admin, token_client, token_admin) =
        register_and_setup();
    let donor2 = Address::generate(&env);
    let donor3 = Address::generate(&env);
    token_admin.mint(&donor2, &1_000_000_000);
    token_admin.mint(&donor3, &1_000_000_000);

    set_timestamp(&env, 1_000);
    let campaign_id = create_default_campaign(
        &env,
        &client,
        &creator,
        &beneficiary,
        &token_client.address,
        2_000,
    );
    let contributions = [2_000_000_i128, 3_000_000, 4_000_000];
    client.donate(&donor1, &campaign_id, &contributions[0], &false, &None);
    client.donate(&donor2, &campaign_id, &contributions[1], &false, &None);
    client.donate(&donor3, &campaign_id, &contributions[2], &false, &None);
    set_timestamp(&env, 3_000);

    client.refund(&campaign_id, &donor1);
    let claim_amount = contributions[1] + contributions[2];
    let beneficiary_before = token_client.balance(&beneficiary);
    let admin_before = token_client.balance(&admin);

    assert_eq!(client.claim_funds(&beneficiary, &campaign_id), claim_amount);
    assert_eq!(token_client.balance(&client.address), 0);

    let fee = token_client.balance(&admin) - admin_before;
    let payout = token_client.balance(&beneficiary) - beneficiary_before;
    assert_eq!(fee, expected_platform_fee(claim_amount));
    assert_eq!(fee + payout, claim_amount);

    assert_eq!(
        client.try_refund(&campaign_id, &donor2),
        Err(Ok(ContractError::RefundNotAllowed))
    );
    assert_eq!(
        client.try_refund(&campaign_id, &donor3),
        Err(Ok(ContractError::RefundNotAllowed))
    );
}

#[test]
fn test_claim_then_refund_attempts_reject_all_donors() {
    let (env, client, creator, beneficiary, donor1, admin, token_client, token_admin) =
        register_and_setup();
    let donor2 = Address::generate(&env);
    let donor3 = Address::generate(&env);
    token_admin.mint(&donor2, &1_000_000_000);
    token_admin.mint(&donor3, &1_000_000_000);

    set_timestamp(&env, 1_000);
    let campaign_id = create_default_campaign(
        &env,
        &client,
        &creator,
        &beneficiary,
        &token_client.address,
        2_000,
    );
    let contributions = [2_000_000_i128, 3_000_000, 4_000_000];
    client.donate(&donor1, &campaign_id, &contributions[0], &false, &None);
    client.donate(&donor2, &campaign_id, &contributions[1], &false, &None);
    client.donate(&donor3, &campaign_id, &contributions[2], &false, &None);
    set_timestamp(&env, 3_000);

    let claim_amount = contributions.iter().sum();
    let beneficiary_before = token_client.balance(&beneficiary);
    let admin_before = token_client.balance(&admin);

    assert_eq!(client.claim_funds(&beneficiary, &campaign_id), claim_amount);
    assert_eq!(token_client.balance(&client.address), 0);

    let fee = token_client.balance(&admin) - admin_before;
    let payout = token_client.balance(&beneficiary) - beneficiary_before;
    assert_eq!(fee, expected_platform_fee(claim_amount));
    assert_eq!(fee + payout, claim_amount);

    for donor in [&donor1, &donor2, &donor3] {
        assert_eq!(
            client.try_refund(&campaign_id, donor),
            Err(Ok(ContractError::RefundNotAllowed))
        );
    }
}

#[test]
fn test_claim_refund_clears_raised_amount() {
    let (env, client, creator, beneficiary, donor, _admin, token_client, _) = register_and_setup();
    set_timestamp(&env, 1_000);

    let campaign_id = create_default_campaign(
        &env,
        &client,
        &creator,
        &beneficiary,
        &token_client.address,
        2_000,
    );
    let donation = 5_000_000_i128;
    client.donate(&donor, &campaign_id, &donation, &false, &None);

    client.cancel_campaign(&campaign_id);

    let c_before = client.get_campaign(&campaign_id);
    assert_eq!(c_before.raised_amount, donation);

    client.claim_refund(&donor, &campaign_id);

    let c_after = client.get_campaign(&campaign_id);
    assert_eq!(
        c_after.raised_amount, 0,
        "raised_amount must be zeroed after claim_refund"
    );
}

// ── claim_refund: failing escrow transfer (#37) ────────────────────────────

#[test]
fn test_claim_refund_returns_transfer_failed_when_escrow_cannot_pay() {
    let (env, client, creator, beneficiary, donor, _admin, token_client, _) = register_and_setup();
    set_timestamp(&env, 1_000);

    let campaign_id = create_default_campaign(
        &env,
        &client,
        &creator,
        &beneficiary,
        &token_client.address,
        2_000,
    );
    let donation = 5_000_000_i128;
    client.donate(&donor, &campaign_id, &donation, &false, &None);
    client.cancel_campaign(&campaign_id);

    // Drain the escrow out from under the refund. The recorded contribution
    // survives while the tokens backing it do not, which is the only state in
    // which `try_transfer` can fail on the happy path's final step.
    token_client.burn(&client.address, &donation);
    assert_eq!(
        token_client.balance(&client.address),
        0,
        "escrow must be empty before the refund is attempted"
    );

    let result = client.try_claim_refund(&donor, &campaign_id);
    assert_eq!(
        result,
        Err(Ok(ContractError::RefundTransferFailed)),
        "a failing escrow transfer must surface as RefundTransferFailed"
    );
}

#[test]
fn test_claim_refund_transfer_failure_rolls_back_contribution() {
    let (env, client, creator, beneficiary, donor, _admin, token_client, token_admin) =
        register_and_setup();
    set_timestamp(&env, 1_000);

    let campaign_id = create_default_campaign(
        &env,
        &client,
        &creator,
        &beneficiary,
        &token_client.address,
        2_000,
    );
    let donation = 5_000_000_i128;
    client.donate(&donor, &campaign_id, &donation, &false, &None);
    client.cancel_campaign(&campaign_id);

    token_client.burn(&client.address, &donation);
    assert_eq!(
        client.try_claim_refund(&donor, &campaign_id),
        Err(Ok(ContractError::RefundTransferFailed))
    );

    // The zeroing of the contribution happens before the transfer, so the
    // failure must roll it back — otherwise a transient token failure would
    // burn the donor's claim permanently.
    let campaign = client.get_campaign(&campaign_id);
    assert_eq!(
        campaign.raised_amount, donation,
        "raised_amount must survive a failed refund"
    );

    // Refill the escrow and the very same refund settles, which only holds if
    // the failed attempt left the contribution intact.
    token_admin.mint(&client.address, &donation);
    assert_eq!(client.claim_refund(&donor, &campaign_id), donation);
    assert_eq!(client.get_campaign(&campaign_id).raised_amount, 0);
}

#[test]
fn test_refund_returns_transfer_failed_and_leaves_contribution_unchanged() {
    let (env, client, creator, beneficiary, donor, _admin, token_client, token_admin) =
        register_and_setup();
    set_timestamp(&env, 1_000);

    let campaign_id = create_default_campaign(
        &env,
        &client,
        &creator,
        &beneficiary,
        &token_client.address,
        2_000,
    );
    let donation = 5_000_000_i128;
    client.donate(&donor, &campaign_id, &donation, &false, &None);

    set_timestamp(&env, 3_000);

    // Drain the escrow so the token transfer cannot succeed.
    token_client.burn(&client.address, &donation);
    assert_eq!(
        token_client.balance(&client.address),
        0,
        "escrow must be empty before the refund is attempted"
    );

    let result = client.try_refund(&campaign_id, &donor);
    assert_eq!(
        result,
        Err(Ok(ContractError::RefundTransferFailed)),
        "a failing escrow transfer must surface as RefundTransferFailed"
    );

    // The contribution must remain unchanged so the donor can retry later.
    let campaign = client.get_campaign(&campaign_id);
    assert_eq!(
        campaign.raised_amount, donation,
        "raised_amount must survive a failed refund"
    );

    // Refill the escrow and the refund settles.
    token_admin.mint(&client.address, &donation);
    let retry = client.try_refund(&campaign_id, &donor);
    assert!(retry.is_ok(), "refund must succeed once escrow is refilled");
    assert_eq!(client.get_campaign(&campaign_id).raised_amount, 0);
}

// ── anonymous donors can still recover their money ─────────────────────────

/// Returns the payload of the last `refund` event emitted by the contract.
fn last_refund_event(
    env: &soroban_sdk::Env,
    contract: &soroban_sdk::Address,
) -> stellar_give::RefundEvent {
    use soroban_sdk::{Symbol, TryFromVal};

    let event = helpers::get_events(env)
        .into_iter()
        .filter(|(addr, topics, _)| {
            addr == contract
                && topics
                    .get(0)
                    .and_then(|t| Symbol::try_from_val(env, &t).ok())
                    == Some(symbol_short!("refund"))
        })
        .last()
        .expect("refund event must be emitted");
    stellar_give::RefundEvent::try_from_val(env, &event.2).expect("event must decode")
}

#[test]
fn test_anonymous_donor_recovers_exact_amount_via_refund_on_expired_campaign() {
    let (env, client, creator, beneficiary, donor, _admin, token_client, _) = register_and_setup();
    set_timestamp(&env, 1_000);

    let campaign_id = create_default_campaign(
        &env,
        &client,
        &creator,
        &beneficiary,
        &token_client.address,
        2_000,
    );
    let before = token_client.balance(&donor);
    let amount = 3_000_000_i128;
    client.donate(&donor, &campaign_id, &amount, &true, &None);
    assert_eq!(token_client.balance(&donor), before - amount);

    set_timestamp(&env, 3_000);
    client.refund(&campaign_id, &donor);
    // Events are only retained for the latest invocation, so read them first.
    let payload = last_refund_event(&env, &client.address);

    assert_eq!(
        token_client.balance(&donor),
        before,
        "anonymous donor must get back exactly what they gave"
    );
    assert_eq!(client.get_campaign(&campaign_id).raised_amount, 0);

    assert_eq!(payload.campaign_id, campaign_id);
    assert_eq!(payload.donor, donor, "refund event carries the real donor");
    assert_eq!(payload.amount, amount);

    // The contribution is spent: a second refund finds nothing.
    assert_eq!(
        client.try_refund(&campaign_id, &donor),
        Err(Ok(ContractError::NothingToRefund))
    );
}

#[test]
fn test_anonymous_donor_recovers_exact_amount_via_claim_refund_on_cancelled_campaign() {
    let (env, client, creator, beneficiary, donor, _admin, token_client, _) = register_and_setup();
    set_timestamp(&env, 1_000);

    let campaign_id = create_default_campaign(
        &env,
        &client,
        &creator,
        &beneficiary,
        &token_client.address,
        2_000,
    );
    let before = token_client.balance(&donor);
    let amount = 3_000_000_i128;
    client.donate(&donor, &campaign_id, &amount, &true, &None);

    client.cancel_campaign(&campaign_id);
    let refunded = client.claim_refund(&donor, &campaign_id);
    let payload = last_refund_event(&env, &client.address);

    assert_eq!(refunded, amount);
    assert_eq!(token_client.balance(&donor), before);
    assert_eq!(client.get_campaign(&campaign_id).raised_amount, 0);

    assert_eq!(payload.campaign_id, campaign_id);
    assert_eq!(payload.donor, donor, "refund event carries the real donor");
    assert_eq!(payload.amount, amount);

    assert_eq!(
        client.try_claim_refund(&donor, &campaign_id),
        Err(Ok(ContractError::NothingToRefund))
    );
}
