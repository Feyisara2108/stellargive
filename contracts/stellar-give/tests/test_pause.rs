#![cfg(test)]

use soroban_sdk::{symbol_short, testutils::Address as _, Address, String, Vec};
use stellar_give::ContractError;

mod helpers;
use helpers::{register_and_setup_without_auth_mock, set_timestamp};

#[test]
fn test_pause_gating() {
    let (env, client, creator, beneficiary, donor, _admin, token_client, _) =
        register_and_setup_without_auth_mock();
    set_timestamp(&env, 1000);

    let mut bens = Vec::new(&env);
    bens.push_back((beneficiary.clone(), 10_000_u32));

    let campaign_id = client.mock_all_auths().create_campaign(
        &creator,
        &bens,
        &String::from_str(&env, "Title"),
        &String::from_str(&env, "Desc"),
        &String::from_str(&env, "https://example.com/meta"),
        &symbol_short!("relief"),
        &10_000_000,
        &2000,
        &token_client.address,
        &None,
    );

    client.mock_all_auths().pause();

    let result = client.mock_all_auths().try_create_campaign(
        &creator,
        &bens,
        &String::from_str(&env, "Title 2"),
        &String::from_str(&env, "Desc 2"),
        &String::from_str(&env, "https://example.com/meta"),
        &symbol_short!("relief"),
        &10_000_000,
        &2000,
        &token_client.address,
        &None,
    );
    assert_eq!(result, Err(Ok(ContractError::ContractPaused)));

    let result_donate =
        client
            .mock_all_auths()
            .try_donate(&donor, &campaign_id, &500, &false, &None);
    assert_eq!(result_donate, Err(Ok(ContractError::ContractPaused)));

    set_timestamp(&env, 3000);
    let result_claim = client
        .mock_all_auths()
        .try_claim_funds(&beneficiary, &campaign_id);
    assert_eq!(result_claim, Err(Ok(ContractError::ContractPaused)));

    let campaign = client.get_campaign(&campaign_id);
    assert_eq!(campaign.id, campaign_id);

    let mut addrs = Vec::new(&env);
    addrs.push_back(Address::generate(&env));
    let result_whitelist = client
        .mock_all_auths()
        .try_add_to_whitelist(&campaign_id, &addrs);
    assert_eq!(
        result_whitelist,
        Err(Ok(ContractError::ContractPaused)),
        "add_to_whitelist while paused must fail with ContractPaused"
    );

    client.mock_all_auths().unpause();

    let claim_res = client
        .mock_all_auths()
        .try_claim_funds(&beneficiary, &campaign_id);
    assert_ne!(claim_res, Err(Ok(ContractError::ContractPaused)));
}

#[test]
fn test_add_to_whitelist_while_paused() {
    let (env, client, creator, beneficiary, _donor, _admin, token_client, _) =
        register_and_setup_without_auth_mock();
    set_timestamp(&env, 1000);

    let mut bens = Vec::new(&env);
    bens.push_back((beneficiary.clone(), 10_000_u32));

    let campaign_id = client.mock_all_auths().create_campaign(
        &creator,
        &bens,
        &String::from_str(&env, "Title"),
        &String::from_str(&env, "Desc"),
        &String::from_str(&env, "https://example.com/meta"),
        &symbol_short!("relief"),
        &10_000_000,
        &2000,
        &token_client.address,
        &None,
    );

    client.mock_all_auths().pause();

    let mut addrs = Vec::new(&env);
    addrs.push_back(Address::generate(&env));

    let result = client
        .mock_all_auths()
        .try_add_to_whitelist(&campaign_id, &addrs);
    assert_eq!(
        result,
        Err(Ok(ContractError::ContractPaused)),
        "add_to_whitelist while paused must return ContractPaused"
    );
}

/// Creates a campaign (auths mocked per call) and returns its ID.
fn create_paused_test_campaign(
    env: &soroban_sdk::Env,
    client: &stellar_give::StellarGiveContractClient<'static>,
    creator: &Address,
    beneficiary: &Address,
    token: &Address,
) -> u64 {
    let mut bens = Vec::new(env);
    bens.push_back((beneficiary.clone(), 10_000_u32));
    client.mock_all_auths().create_campaign(
        creator,
        &bens,
        &String::from_str(env, "Title"),
        &String::from_str(env, "Desc"),
        &String::from_str(env, "https://example.com/meta"),
        &symbol_short!("relief"),
        &10_000_000,
        &2000,
        token,
        &None,
    )
}

#[test]
fn test_claim_refund_works_while_paused() {
    let (env, client, creator, beneficiary, donor, _admin, token_client, _) =
        register_and_setup_without_auth_mock();
    set_timestamp(&env, 1000);
    let campaign_id =
        create_paused_test_campaign(&env, &client, &creator, &beneficiary, &token_client.address);

    let before = token_client.balance(&donor);
    client
        .mock_all_auths()
        .donate(&donor, &campaign_id, &3_000_000, &false, &None);
    client.mock_all_auths().cancel_campaign(&campaign_id);
    client.mock_all_auths().pause();

    let refunded = client.mock_all_auths().claim_refund(&donor, &campaign_id);

    assert_eq!(refunded, 3_000_000);
    assert_eq!(
        token_client.balance(&donor),
        before,
        "donor must be refunded in full while paused"
    );
}

#[test]
fn test_set_owner_and_get_owner_work_while_paused() {
    let (env, client, _creator, _beneficiary, _donor, admin, _token_client, _) =
        register_and_setup_without_auth_mock();
    client.mock_all_auths().pause();

    assert_eq!(client.get_owner(), admin);

    let new_owner = Address::generate(&env);
    client.mock_all_auths().set_owner(&new_owner);
    assert_eq!(client.get_owner(), new_owner);
}

#[test]
fn test_read_only_getters_work_while_paused() {
    let (env, client, creator, beneficiary, donor, _admin, token_client, _) =
        register_and_setup_without_auth_mock();
    set_timestamp(&env, 1000);
    let campaign_id =
        create_paused_test_campaign(&env, &client, &creator, &beneficiary, &token_client.address);
    client
        .mock_all_auths()
        .donate(&donor, &campaign_id, &2_000_000, &false, &None);
    client
        .mock_all_auths()
        .add_update(&campaign_id, &String::from_str(&env, "Progress update"));

    client.mock_all_auths().pause();

    assert_eq!(client.get_campaign(&campaign_id).id, campaign_id);

    let mut ids = Vec::new(&env);
    ids.push_back(campaign_id);
    let campaigns = client.get_campaigns(&ids);
    assert_eq!(campaigns.len(), 1);
    assert_eq!(campaigns.get(0).unwrap().unwrap().id, campaign_id);

    assert_eq!(client.get_campaigns_paged(&0, &10).len(), 1);
    assert_eq!(client.get_campaigns_by_creator(&creator).len(), 1);

    let top = client.get_top_donors(&campaign_id);
    assert_eq!(top.len(), 1);
    assert_eq!(top.get(0).unwrap(), (donor.clone(), 2_000_000));

    assert_eq!(client.get_time_left(&campaign_id), 1000);
    assert_eq!(client.get_total_campaigns(), 1);

    let updates = client.get_updates(&campaign_id);
    assert_eq!(updates.len(), 1);
    assert_eq!(
        updates.get(0).unwrap().content,
        String::from_str(&env, "Progress update")
    );
}
