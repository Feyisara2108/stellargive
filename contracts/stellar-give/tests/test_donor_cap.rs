//! Donor-cap edge case coverage for `donate` (#523).
//!
//! `max_per_donor` enforces a per-donor cumulative cap by summing prior
//! contributions (`read_donor_contribution`) and rejecting any donation that
//! would push the cumulative total past the cap. These tests exercise the
//! exact-cap boundary, the cap+1 boundary, cumulative rejection across two
//! individually valid donations, and the unbounded (`max_per_donor: None`)
//! case.

use soroban_sdk::{symbol_short, Env, String};
use stellar_give::{ContractError, StellarGiveContractClient, MIN_DONATION};

mod helpers;
use helpers::{register_and_setup, set_timestamp, single_ben};

const CAP: i128 = 5_000_000_i128;

fn create_capped_campaign(
    env: &Env,
    client: &StellarGiveContractClient<'static>,
    creator: &soroban_sdk::Address,
    beneficiary: &soroban_sdk::Address,
    token_address: &soroban_sdk::Address,
) -> u64 {
    let bens = single_ben(env, beneficiary);
    client.create_campaign(
        creator,
        &bens,
        &String::from_str(env, "Donor Cap Campaign"),
        &String::from_str(env, "A test campaign description."),
        &String::from_str(env, "https://example.com/meta"),
        &symbol_short!("relief"),
        &50_000_000_i128, // target far above CAP so donations stay Active
        &2_000_u64,
        token_address,
        &Some(CAP),
    )
}

#[test]
fn test_donation_reaching_exact_cap_succeeds() {
    let (env, client, creator, beneficiary, donor, _admin, token_client, _token_admin_client) =
        register_and_setup();
    set_timestamp(&env, 1_000);
    let campaign_id =
        create_capped_campaign(&env, &client, &creator, &beneficiary, &token_client.address);

    client.donate(&donor, &campaign_id, &4_000_000, &false, &None);
    client.donate(&donor, &campaign_id, &1_000_000, &false, &None); // cumulative == CAP exactly

    let campaign = client.get_campaign(&campaign_id);
    assert_eq!(
        campaign.raised_amount, CAP,
        "cumulative total landing exactly on the cap must be accepted"
    );
}

#[test]
fn test_donation_one_stroop_over_cap_rejected() {
    let (env, client, creator, beneficiary, donor, _admin, token_client, _token_admin_client) =
        register_and_setup();
    set_timestamp(&env, 1_000);
    let campaign_id =
        create_capped_campaign(&env, &client, &creator, &beneficiary, &token_client.address);

    client.donate(&donor, &campaign_id, &4_000_001, &false, &None);
    let result = client.try_donate(&donor, &campaign_id, &1_000_000, &false, &None);

    assert_eq!(
        result,
        Err(Ok(ContractError::ExceedsDonorCap)),
        "cumulative total landing one stroop over the cap must be rejected"
    );

    let campaign = client.get_campaign(&campaign_id);
    assert_eq!(
        campaign.raised_amount, 4_000_001,
        "the rejected donation must not affect raised_amount"
    );
}

#[test]
fn test_two_individually_valid_donations_cumulatively_exceed_cap() {
    let (env, client, creator, beneficiary, donor, _admin, token_client, _token_admin_client) =
        register_and_setup();
    set_timestamp(&env, 1_000);
    let campaign_id =
        create_capped_campaign(&env, &client, &creator, &beneficiary, &token_client.address);

    // Both donations are individually well under CAP, but their sum
    // (6_000_000) is not.
    client.donate(&donor, &campaign_id, &3_000_000, &false, &None);
    let result = client.try_donate(&donor, &campaign_id, &3_000_000, &false, &None);

    assert_eq!(
        result,
        Err(Ok(ContractError::ExceedsDonorCap)),
        "second donation must be rejected once the cumulative total would exceed the cap"
    );

    let campaign = client.get_campaign(&campaign_id);
    assert_eq!(
        campaign.raised_amount, 3_000_000,
        "only the first, accepted donation should be reflected in raised_amount"
    );
}

#[test]
fn test_no_cap_accepts_arbitrarily_large_donation() {
    let (env, client, creator, beneficiary, donor, _admin, token_client, token_admin_client) =
        register_and_setup();
    set_timestamp(&env, 1_000);

    let bens = single_ben(&env, &beneficiary);
    let huge_amount = i128::MAX / 4;
    token_admin_client.mint(&donor, &huge_amount);

    let campaign_id = client.create_campaign(
        &creator,
        &bens,
        &String::from_str(&env, "No Cap Campaign"),
        &String::from_str(&env, "A test campaign description."),
        &String::from_str(&env, "https://example.com/meta"),
        &symbol_short!("relief"),
        &(i128::MAX / 2),
        &2_000_u64,
        &token_client.address,
        &None, // no donor cap
    );

    client.donate(&donor, &campaign_id, &huge_amount, &false, &None);

    let campaign = client.get_campaign(&campaign_id);
    assert_eq!(
        campaign.raised_amount, huge_amount,
        "campaigns without max_per_donor must accept arbitrarily large donations"
    );
}

#[test]
fn test_donor_cap_boundary_one_below_limit_succeeds() {
    let (env, client, creator, beneficiary, donor, _admin, token_client, _token_admin_client) =
        register_and_setup();
    set_timestamp(&env, 1_000);
    let campaign_id =
        create_capped_campaign(&env, &client, &creator, &beneficiary, &token_client.address);

    let amount = CAP - 1;
    let result = client.try_donate(&donor, &campaign_id, &amount, &false, &None);
    assert!(
        result.is_ok(),
        "donating exactly one stroop below cap must succeed"
    );
}

#[test]
fn test_donor_cap_boundary_exact_limit_succeeds() {
    let (env, client, creator, beneficiary, donor, _admin, token_client, _token_admin_client) =
        register_and_setup();
    set_timestamp(&env, 1_000);
    let campaign_id =
        create_capped_campaign(&env, &client, &creator, &beneficiary, &token_client.address);

    let result = client.try_donate(&donor, &campaign_id, &CAP, &false, &None);
    assert!(
        result.is_ok(),
        "donating exactly the cap amount must succeed"
    );
}

#[test]
fn test_donor_cap_boundary_one_above_limit_fails() {
    let (env, client, creator, beneficiary, donor, _admin, token_client, _token_admin_client) =
        register_and_setup();
    set_timestamp(&env, 1_000);
    let campaign_id =
        create_capped_campaign(&env, &client, &creator, &beneficiary, &token_client.address);

    let amount = CAP + 1;
    let result = client.try_donate(&donor, &campaign_id, &amount, &false, &None);
    assert_eq!(
        result,
        Err(Ok(ContractError::ExceedsDonorCap)),
        "donating one stroop above cap must fail"
    );
}

#[test]
fn test_whitelisted_donor_still_subject_to_donor_cap() {
    let (env, client, creator, beneficiary, donor, _admin, token_client, _token_admin_client) =
        register_and_setup();
    set_timestamp(&env, 1_000);
    let campaign_id =
        create_capped_campaign(&env, &client, &creator, &beneficiary, &token_client.address);

    let key = (symbol_short!("CMP"), campaign_id);
    env.as_contract(&client.address, || {
        let mut campaign: stellar_give::Campaign = env.storage().persistent().get(&key).unwrap();
        campaign.is_private = true;
        env.storage().persistent().set(&key, &campaign);
    });

    let mut addrs = soroban_sdk::Vec::new(&env);
    addrs.push_back(donor.clone());
    client.add_to_whitelist(&campaign_id, &addrs);

    // Whitelisted donor should still hit the cap if they donate too much
    let amount = CAP + 1;
    let result = client.try_donate(&donor, &campaign_id, &amount, &false, &None);
    assert_eq!(
        result,
        Err(Ok(ContractError::ExceedsDonorCap)),
        "whitelisted donors are still subject to donor cap"
    );
}

#[test]
fn test_non_whitelisted_donor_rejected_even_under_cap() {
    let (env, client, creator, beneficiary, donor, _admin, token_client, _token_admin_client) =
        register_and_setup();
    set_timestamp(&env, 1_000);
    let campaign_id =
        create_capped_campaign(&env, &client, &creator, &beneficiary, &token_client.address);

    let key = (symbol_short!("CMP"), campaign_id);
    env.as_contract(&client.address, || {
        let mut campaign: stellar_give::Campaign = env.storage().persistent().get(&key).unwrap();
        campaign.is_private = true;
        env.storage().persistent().set(&key, &campaign);
    });

    // Donor is NOT whitelisted. Attempting to donate an amount well under the cap.
    let amount = CAP - 1_000_000;
    let result = client.try_donate(&donor, &campaign_id, &amount, &false, &None);
    assert_eq!(
        result,
        Err(Ok(ContractError::NotWhitelisted)),
        "non-whitelisted donor must be rejected immediately, even if donation is below cap"
    );
}

// ── create_campaign rejects unusable caps (#1355) ──────────────────────────

fn try_create_with_cap(
    env: &Env,
    client: &StellarGiveContractClient<'static>,
    creator: &soroban_sdk::Address,
    beneficiary: &soroban_sdk::Address,
    token_address: &soroban_sdk::Address,
    cap: i128,
) -> Result<u64, ContractError> {
    let bens = single_ben(env, beneficiary);
    match client.try_create_campaign(
        creator,
        &bens,
        &String::from_str(env, "Donor Cap Campaign"),
        &String::from_str(env, "A test campaign description."),
        &String::from_str(env, "https://example.com/meta"),
        &symbol_short!("relief"),
        &50_000_000_i128,
        &2_000_u64,
        token_address,
        &Some(cap),
    ) {
        Ok(Ok(id)) => Ok(id),
        Err(Ok(err)) => Err(err),
        other => panic!("unexpected create_campaign result: {other:?}"),
    }
}

#[test]
fn test_create_rejects_cap_below_min_donation() {
    let (env, client, creator, beneficiary, _donor, _admin, token_client, _token_admin_client) =
        register_and_setup();
    set_timestamp(&env, 1_000);

    for cap in [0_i128, -1, MIN_DONATION - 1] {
        let result = try_create_with_cap(
            &env,
            &client,
            &creator,
            &beneficiary,
            &token_client.address,
            cap,
        );
        assert_eq!(
            result,
            Err(ContractError::InvalidAmount),
            "cap {cap} must be rejected"
        );
    }
}

#[test]
fn test_create_accepts_cap_equal_to_min_donation() {
    let (env, client, creator, beneficiary, donor, _admin, token_client, _token_admin_client) =
        register_and_setup();
    set_timestamp(&env, 1_000);

    let token = token_client.address.clone();
    let result = try_create_with_cap(&env, &client, &creator, &beneficiary, &token, MIN_DONATION);
    let campaign_id = result.expect("a cap equal to MIN_DONATION must be accepted");

    client.donate(&donor, &campaign_id, &MIN_DONATION, &false, &None);
    assert_eq!(
        client.get_campaign(&campaign_id).raised_amount,
        MIN_DONATION
    );
}

#[test]
fn test_anonymous_and_public_donations_count_toward_same_donor_cap() {
    let (env, client, creator, beneficiary, donor, _admin, token_client, _token_admin_client) =
        register_and_setup();
    set_timestamp(&env, 1_000);
    let campaign_id =
        create_capped_campaign(&env, &client, &creator, &beneficiary, &token_client.address);

    // Anonymous donation is recorded under the real donor...
    client.donate(&donor, &campaign_id, &4_000_000, &true, &None);

    // ...so a public donation that would pass the cap on its own is rejected.
    let over = client.try_donate(&donor, &campaign_id, &1_000_001, &false, &None);
    assert_eq!(over, Err(Ok(ContractError::ExceedsDonorCap)));

    // And the same holds in the other order: the remainder up to the cap is accepted.
    client.donate(&donor, &campaign_id, &1_000_000, &false, &None);
    let after_cap = client.try_donate(&donor, &campaign_id, &MIN_DONATION, &true, &None);
    assert_eq!(after_cap, Err(Ok(ContractError::ExceedsDonorCap)));

    assert_eq!(client.get_campaign(&campaign_id).raised_amount, CAP);
}
