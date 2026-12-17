//! Negative auth tests: each entry point must reject invocation from
//! an unauthorized address.

use soroban_sdk::testutils::{Address as _, MockAuth, MockAuthInvoke};
use soroban_sdk::{symbol_short, Address, BytesN, IntoVal, String, Vec};

mod helpers;
use helpers::{create_default_campaign, register_and_setup_without_auth_mock, set_timestamp};

// =============================================================================
// cancel_campaign — creator auth required
// =============================================================================

#[test]
fn test_cancel_campaign_requires_creator_auth() {
    let (env, client, creator, beneficiary, _donor, _admin, token_client, _) =
        register_and_setup_without_auth_mock();
    set_timestamp(&env, 1_000);

    let campaign_id = create_default_campaign(
        &env,
        &client.mock_all_auths(),
        &creator,
        &beneficiary,
        &token_client.address,
        2_000,
    );

    let attacker = Address::generate(&env);
    let result = client
        .mock_auths(&[MockAuth {
            address: &attacker,
            invoke: &MockAuthInvoke {
                contract: &client.address,
                fn_name: "cancel_campaign",
                args: (campaign_id,).into_val(&env),
                sub_invokes: &[],
            },
        }])
        .try_cancel_campaign(&campaign_id);
    assert!(result.is_err(), "non-creator must be rejected by cancel");
}

// =============================================================================
// add_update — creator auth required
// =============================================================================

#[test]
fn test_add_update_requires_creator_auth() {
    let (env, client, creator, beneficiary, _donor, _admin, token_client, _) =
        register_and_setup_without_auth_mock();
    set_timestamp(&env, 1_000);

    let campaign_id = create_default_campaign(
        &env,
        &client.mock_all_auths(),
        &creator,
        &beneficiary,
        &token_client.address,
        2_000,
    );

    let attacker = Address::generate(&env);
    let content = String::from_str(&env, "Valid update");
    let result = client
        .mock_auths(&[MockAuth {
            address: &attacker,
            invoke: &MockAuthInvoke {
                contract: &client.address,
                fn_name: "add_update",
                args: (campaign_id, content.clone()).into_val(&env),
                sub_invokes: &[],
            },
        }])
        .try_add_update(&campaign_id, &content);
    assert!(
        result.is_err(),
        "non-creator must be rejected by add_update"
    );
}

// =============================================================================
// add_to_whitelist — creator auth required
// =============================================================================

#[test]
fn test_add_to_whitelist_requires_creator_auth() {
    let (env, client, creator, beneficiary, _donor, _admin, token_client, _) =
        register_and_setup_without_auth_mock();
    set_timestamp(&env, 1_000);

    let campaign_id = create_default_campaign(
        &env,
        &client.mock_all_auths(),
        &creator,
        &beneficiary,
        &token_client.address,
        2_000,
    );

    let attacker = Address::generate(&env);
    let mut addrs = Vec::new(&env);
    addrs.push_back(attacker.clone());

    let result = client
        .mock_auths(&[MockAuth {
            address: &attacker,
            invoke: &MockAuthInvoke {
                contract: &client.address,
                fn_name: "add_to_whitelist",
                args: (campaign_id, addrs.clone()).into_val(&env),
                sub_invokes: &[],
            },
        }])
        .try_add_to_whitelist(&campaign_id, &addrs);
    assert!(result.is_err(), "non-creator must be rejected by whitelist");
}

// =============================================================================
// pause — admin auth required
// =============================================================================

#[test]
fn test_pause_requires_admin_auth() {
    let (env, client, _creator, _beneficiary, donor, _admin, _token_client, _) =
        register_and_setup_without_auth_mock();

    let result = client
        .mock_auths(&[MockAuth {
            address: &donor,
            invoke: &MockAuthInvoke {
                contract: &client.address,
                fn_name: "pause",
                args: ().into_val(&env),
                sub_invokes: &[],
            },
        }])
        .try_pause();
    assert!(result.is_err(), "non-admin must be rejected by pause");
}

// =============================================================================
// unpause — admin auth required
// =============================================================================

#[test]
fn test_unpause_requires_admin_auth() {
    let (env, client, _creator, _beneficiary, donor, _admin, _token_client, _) =
        register_and_setup_without_auth_mock();

    client.mock_all_auths().pause();

    let result = client
        .mock_auths(&[MockAuth {
            address: &donor,
            invoke: &MockAuthInvoke {
                contract: &client.address,
                fn_name: "unpause",
                args: ().into_val(&env),
                sub_invokes: &[],
            },
        }])
        .try_unpause();
    assert!(result.is_err(), "non-admin must be rejected by unpause");
}

// =============================================================================
// set_owner — owner auth required (owner is platform_admin)
// =============================================================================

#[test]
fn test_set_owner_rejects_non_owner() {
    let (env, client, _creator, _beneficiary, _donor, _admin, _token_client, _) =
        register_and_setup_without_auth_mock();

    let attacker = Address::generate(&env);
    let new_owner = Address::generate(&env);
    let result = client
        .mock_auths(&[MockAuth {
            address: &attacker,
            invoke: &MockAuthInvoke {
                contract: &client.address,
                fn_name: "set_owner",
                args: (new_owner.clone(),).into_val(&env),
                sub_invokes: &[],
            },
        }])
        .try_set_owner(&new_owner);
    assert!(result.is_err());
}

// =============================================================================
// upgrade — owner auth required (owner is platform_admin)
// =============================================================================

#[test]
fn test_upgrade_rejects_non_owner() {
    let (env, client, _creator, _beneficiary, _donor, _admin, _token_client, _) =
        register_and_setup_without_auth_mock();

    let attacker = Address::generate(&env);
    let hash = BytesN::<32>::from_array(&env, &[0u8; 32]);
    let result = client
        .mock_auths(&[MockAuth {
            address: &attacker,
            invoke: &MockAuthInvoke {
                contract: &client.address,
                fn_name: "upgrade",
                args: (hash.clone(),).into_val(&env),
                sub_invokes: &[],
            },
        }])
        .try_upgrade(&hash);
    assert!(result.is_err());
}

// #1149 — assert Unauthorized and AlreadyInitialized errors explicitly

// Despite its name, this test asserts the host auth abort, not
// `ContractError::Unauthorized`. The enum value is asserted for `claim_funds`
// in `test_claim_funds.rs::unauthorized_claim_fails`.
#[test]
fn test_unauthorized_error_asserted() {
    let (env, client, creator, beneficiary, _donor, _admin, token_client, _) =
        register_and_setup_without_auth_mock();
    set_timestamp(&env, 1_000);

    let campaign_id = create_default_campaign(
        &env,
        &client.mock_all_auths(),
        &creator,
        &beneficiary,
        &token_client.address,
        2_000,
    );

    let attacker = Address::generate(&env);
    let result = client
        .mock_auths(&[MockAuth {
            address: &attacker,
            invoke: &MockAuthInvoke {
                contract: &client.address,
                fn_name: "cancel_campaign",
                args: (campaign_id,).into_val(&env),
                sub_invokes: &[],
            },
        }])
        .try_cancel_campaign(&campaign_id);

    // cancel_campaign gates on `creator.require_auth()`, so a caller who is not the creator is
    // stopped by the host's auth check (an abort), not by a `ContractError` the contract returns.
    assert_eq!(result, Err(Err(soroban_sdk::InvokeError::Abort)));
}

#[test]
fn test_already_initialized_error_asserted() {
    let (_env, client, creator, _beneficiary, _donor, _admin, _token_client, _) =
        register_and_setup_without_auth_mock();

    // The helper has already initialized the contract, so a second initialize must be rejected.
    let result = client.mock_all_auths().try_initialize(&creator);
    assert_eq!(
        result,
        Err(Ok(stellar_give::ContractError::AlreadyInitialized))
    );
}

use soroban_sdk::{testutils::AuthorizedFunction, Env, InvokeError, Symbol, Val};
use stellar_give::StellarGiveContractClient;

fn wrong_signer(env: &Env, contract: &Address, name: &str, args: Vec<Val>) {
    env.mock_auths(&[MockAuth {
        address: &Address::generate(env),
        invoke: &MockAuthInvoke {
            contract,
            fn_name: name,
            args,
            sub_invokes: &[],
        },
    }]);
}

fn assert_signer(env: &Env, contract: &Address, signer: &Address, name: &str, args: Vec<Val>) {
    let auths = env.auths();
    assert_eq!(auths.len(), 1);
    assert_eq!(&auths[0].0, signer);
    assert_eq!(
        auths[0].1.function,
        AuthorizedFunction::Contract((contract.clone(), Symbol::new(env, name), args))
    );
}

#[test]
fn initialize_wrong_signer() {
    let (env, client, _, _, _, admin, _, _) = helpers::register_without_initialize();
    wrong_signer(
        &env,
        &client.address,
        "initialize",
        (&admin,).into_val(&env),
    );
    assert_eq!(client.try_initialize(&admin), Err(Err(InvokeError::Abort)));
    assert_eq!(
        client.try_get_owner(),
        Err(Ok(stellar_give::ContractError::NotInitialized))
    );
    client.mock_all_auths().initialize(&admin);
}

#[test]
fn initialize_records_admin() {
    let (env, client, _, _, _, admin, _, _) = helpers::register_without_initialize();
    client.initialize(&admin);
    assert_signer(
        &env,
        &client.address,
        &admin,
        "initialize",
        (&admin,).into_val(&env),
    );
}

fn campaign_args(env: &Env, creator: &Address, beneficiary: &Address, token: &Address) -> Vec<Val> {
    (
        creator,
        helpers::single_ben(env, beneficiary),
        String::from_str(env, "Test Campaign"),
        String::from_str(env, "A test campaign description."),
        String::from_str(env, "https://example.com/meta"),
        symbol_short!("relief"),
        10_000_000i128,
        2000u64,
        token,
        None::<i128>,
    )
        .into_val(env)
}

#[test]
fn create_campaign_wrong_signer() {
    let (env, client, creator, beneficiary, _, _, token, _) = helpers::register_and_setup();
    set_timestamp(&env, 1000);
    let args = campaign_args(&env, &creator, &beneficiary, &token.address);
    wrong_signer(&env, &client.address, "create_campaign", args.clone());
    let result = env.try_invoke_contract::<u64, stellar_give::ContractError>(
        &client.address,
        &Symbol::new(&env, "create_campaign"),
        args,
    );
    assert_eq!(result, Err(Err(InvokeError::Abort)));
    assert_eq!(client.get_total_campaigns(), 0);
    assert!(client.get_campaigns_by_creator(&creator).is_empty());
}

#[test]
fn create_campaign_records_creator() {
    let (env, client, creator, beneficiary, _, _, token, _) = helpers::register_and_setup();
    set_timestamp(&env, 1000);
    create_default_campaign(&env, &client, &creator, &beneficiary, &token.address, 2000);
    assert_signer(
        &env,
        &client.address,
        &creator,
        "create_campaign",
        campaign_args(&env, &creator, &beneficiary, &token.address),
    );
}

fn campaign_state(
    env: &Env,
    client: &StellarGiveContractClient<'_>,
    token: &soroban_sdk::token::Client<'_>,
    id: u64,
    donor: &Address,
    beneficiary: &Address,
) -> (
    i128,
    i128,
    i128,
    i128,
    Option<i128>,
    stellar_give::CampaignStatus,
) {
    let campaign = client.get_campaign(&id);
    let contribution = env.as_contract(&client.address, || {
        env.storage()
            .persistent()
            .get(&(symbol_short!("DCON"), id, donor.clone()))
    });
    (
        token.balance(&client.address),
        token.balance(donor),
        token.balance(beneficiary),
        campaign.raised_amount,
        contribution,
        campaign.status,
    )
}

#[test]
fn donate_wrong_signer() {
    let (env, client, creator, beneficiary, donor, _, token, _) = helpers::register_and_setup();
    set_timestamp(&env, 1000);
    let id = create_default_campaign(&env, &client, &creator, &beneficiary, &token.address, 2000);

    let state = || campaign_state(&env, &client, &token, id, &donor, &beneficiary);
    let before = state();
    wrong_signer(
        &env,
        &client.address,
        "donate",
        (&donor, &id, &5_000_000i128, &false, &None::<String>).into_val(&env),
    );
    assert_eq!(
        client.try_donate(&donor, &id, &5_000_000i128, &false, &None::<String>),
        Err(Err(InvokeError::Abort))
    );
    assert_eq!(state(), before);
}

#[test]
fn donate_records_donor() {
    let (env, client, creator, beneficiary, donor, _, token, _) = helpers::register_and_setup();
    set_timestamp(&env, 1000);
    let id = create_default_campaign(&env, &client, &creator, &beneficiary, &token.address, 2000);

    client.donate(&donor, &id, &5_000_000i128, &false, &None::<String>);
    assert_signer(
        &env,
        &client.address,
        &donor,
        "donate",
        (&donor, &id, &5_000_000i128, &false, &None::<String>).into_val(&env),
    );
}

#[test]
fn claim_funds_wrong_signer() {
    let (env, client, creator, beneficiary, donor, _, token, _) = helpers::register_and_setup();
    set_timestamp(&env, 1000);
    let id = create_default_campaign(&env, &client, &creator, &beneficiary, &token.address, 2000);

    client.donate(&donor, &id, &5_000_000, &false, &None);
    set_timestamp(&env, 2001);

    let state = || campaign_state(&env, &client, &token, id, &donor, &beneficiary);
    let before = state();
    wrong_signer(
        &env,
        &client.address,
        "claim_funds",
        (&beneficiary, &id).into_val(&env),
    );
    assert_eq!(
        client.try_claim_funds(&beneficiary, &id),
        Err(Err(InvokeError::Abort))
    );
    assert_eq!(state(), before);
}

#[test]
fn claim_funds_records_beneficiary() {
    let (env, client, creator, beneficiary, donor, _, token, _) = helpers::register_and_setup();
    set_timestamp(&env, 1000);
    let id = create_default_campaign(&env, &client, &creator, &beneficiary, &token.address, 2000);

    client.donate(&donor, &id, &5_000_000, &false, &None);
    set_timestamp(&env, 2001);
    client.claim_funds(&beneficiary, &id);
    assert_signer(
        &env,
        &client.address,
        &beneficiary,
        "claim_funds",
        (&beneficiary, &id).into_val(&env),
    );
}

#[test]
fn refund_wrong_signer() {
    let (env, client, creator, beneficiary, donor, _, token, _) = helpers::register_and_setup();
    set_timestamp(&env, 1000);
    let id = create_default_campaign(&env, &client, &creator, &beneficiary, &token.address, 2000);

    client.donate(&donor, &id, &5_000_000, &false, &None);
    set_timestamp(&env, 2001);

    let state = || campaign_state(&env, &client, &token, id, &donor, &beneficiary);
    let before = state();
    wrong_signer(
        &env,
        &client.address,
        "refund",
        (&id, &donor).into_val(&env),
    );
    assert_eq!(client.try_refund(&id, &donor), Err(Err(InvokeError::Abort)));
    assert_eq!(state(), before);
}

#[test]
fn refund_records_donor() {
    let (env, client, creator, beneficiary, donor, _, token, _) = helpers::register_and_setup();
    set_timestamp(&env, 1000);
    let id = create_default_campaign(&env, &client, &creator, &beneficiary, &token.address, 2000);

    client.donate(&donor, &id, &5_000_000, &false, &None);
    set_timestamp(&env, 2001);
    client.refund(&id, &donor);
    assert_signer(
        &env,
        &client.address,
        &donor,
        "refund",
        (&id, &donor).into_val(&env),
    );
}

#[test]
fn claim_refund_wrong_signer() {
    let (env, client, creator, beneficiary, donor, _, token, _) = helpers::register_and_setup();
    set_timestamp(&env, 1000);
    let id = create_default_campaign(&env, &client, &creator, &beneficiary, &token.address, 2000);

    client.donate(&donor, &id, &5_000_000, &false, &None);
    client.cancel_campaign(&id);

    let state = || campaign_state(&env, &client, &token, id, &donor, &beneficiary);
    let before = state();
    wrong_signer(
        &env,
        &client.address,
        "claim_refund",
        (&donor, &id).into_val(&env),
    );
    assert_eq!(
        client.try_claim_refund(&donor, &id),
        Err(Err(InvokeError::Abort))
    );
    assert_eq!(state(), before);
}

#[test]
fn claim_refund_records_donor() {
    let (env, client, creator, beneficiary, donor, _, token, _) = helpers::register_and_setup();
    set_timestamp(&env, 1000);
    let id = create_default_campaign(&env, &client, &creator, &beneficiary, &token.address, 2000);

    client.donate(&donor, &id, &5_000_000, &false, &None);
    client.cancel_campaign(&id);
    client.claim_refund(&donor, &id);
    assert_signer(
        &env,
        &client.address,
        &donor,
        "claim_refund",
        (&donor, &id).into_val(&env),
    );
}
