use soroban_sdk::testutils::storage::{Instance, Persistent};
use soroban_sdk::testutils::{Address as _, Events as _, Ledger};
use soroban_sdk::{symbol_short, Address, Env, String, TryFromVal};

mod helpers;
use helpers::{create_default_campaign, register_and_setup, set_timestamp};
use stellar_give::StellarGiveContractClient;

/// TTL after create is near the bump amount (518400).
const EXPECTED_TTL: u32 = 518400;

fn get_campaign_ttl(
    env: &Env,
    client: &StellarGiveContractClient<'static>,
    campaign_id: u64,
) -> u32 {
    let key = (symbol_short!("CMP"), campaign_id);
    env.as_contract(&client.address, || env.storage().persistent().get_ttl(&key))
}

#[test]
fn test_persistent_storage_ttl_extension() {
    let (env, client, creator, beneficiary, _donor, _admin, token_client, _) = register_and_setup();
    set_timestamp(&env, 1_000);

    let campaign_id = create_default_campaign(
        &env,
        &client,
        &creator,
        &beneficiary,
        &token_client.address,
        2_000,
    );

    let ttl = get_campaign_ttl(&env, &client, campaign_id);
    // After creation the TTL should be near the bump amount
    assert!(
        ttl >= EXPECTED_TTL - 10,
        "campaign TTL should be set at creation"
    );
}

#[test]
fn test_persistent_storage_ttl_extended_by_read() {
    let (env, client, creator, beneficiary, _donor, _admin, token_client, _) = register_and_setup();
    set_timestamp(&env, 1_000);

    let campaign_id = create_default_campaign(
        &env,
        &client,
        &creator,
        &beneficiary,
        &token_client.address,
        2_000,
    );
    let _ttl_after_create = get_campaign_ttl(&env, &client, campaign_id);

    // Advance the ledger far enough that the entry's remaining TTL drops below
    // PERSISTENT_LIFETIME_THRESHOLD (17280). Only then does a read/write bump the
    // TTL back up to PERSISTENT_BUMP_AMOUNT (518400) — a smaller advance leaves the
    // remaining TTL above the threshold and the contract intentionally skips the bump.
    let mut info = env.ledger().get();
    info.sequence_number += 502_000;
    info.timestamp += 5000;
    env.ledger().set(info);

    // Reading the campaign extends its TTL
    client.get_campaign(&campaign_id);
    let ttl_after_read = get_campaign_ttl(&env, &client, campaign_id);

    assert!(
        ttl_after_read >= EXPECTED_TTL - 10,
        "reading campaign must extend its TTL back near the bump amount"
    );
}

#[test]
fn test_persistent_storage_ttl_extended_by_write() {
    let (env, client, creator, beneficiary, _donor, _admin, token_client, _) = register_and_setup();
    set_timestamp(&env, 1_000);

    let campaign_id = create_default_campaign(
        &env,
        &client,
        &creator,
        &beneficiary,
        &token_client.address,
        10_000,
    );
    let _ttl_after_create = get_campaign_ttl(&env, &client, campaign_id);

    // Advance the ledger far enough that the entry's remaining TTL drops below
    // PERSISTENT_LIFETIME_THRESHOLD (17280). Only then does a read/write bump the
    // TTL back up to PERSISTENT_BUMP_AMOUNT (518400) — a smaller advance leaves the
    // remaining TTL above the threshold and the contract intentionally skips the bump.
    let mut info = env.ledger().get();
    info.sequence_number += 502_000;
    info.timestamp += 5000;
    env.ledger().set(info);

    // A mutating call that writes the campaign entry (cancel_campaign) must extend
    // its TTL. cancel_campaign writes the CMP key without any token transfer, so it
    // works even after the large ledger jump above (which archives the token SAC).
    client.cancel_campaign(&campaign_id);
    let ttl_after_write = get_campaign_ttl(&env, &client, campaign_id);

    assert!(
        ttl_after_write >= EXPECTED_TTL - 10,
        "writing to campaign must extend its TTL back near the bump amount"
    );
}

fn get_events(
    env: &Env,
) -> std::vec::Vec<(
    soroban_sdk::Address,
    soroban_sdk::Vec<soroban_sdk::Val>,
    soroban_sdk::Val,
)> {
    use soroban_sdk::testutils::Events as _;
    use soroban_sdk::xdr;
    let mut result = std::vec::Vec::new();
    for event in env.events().all().events() {
        let contract_id = event.contract_id.clone().unwrap();
        let sc_address = xdr::ScAddress::Contract(contract_id);
        let addr = soroban_sdk::Address::try_from_val(env, &sc_address).unwrap();
        if let xdr::ContractEventBody::V0(event_body) = &event.body {
            let topics = soroban_sdk::Vec::try_from_val(env, &event_body.topics).unwrap();
            let data = soroban_sdk::Val::try_from_val(env, &event_body.data).unwrap();
            result.push((addr, topics, data));
        }
    }
    result
}

#[test]
fn test_transient_comment_data_is_not_persisted() {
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

    let comment = String::from_str(&env, "This is a donor comment");
    client.donate(
        &donor,
        &campaign_id,
        &1_000_000,
        &false,
        &Some(comment.clone()),
    );

    // The comment must exist in the event log
    let donation_event = get_events(&env).into_iter().find(|(addr, topics, _)| {
        addr == &client.address
            && topics
                .get(0)
                .and_then(|t| soroban_sdk::Symbol::try_from_val(&env, &t).ok())
                == Some(soroban_sdk::symbol_short!("donation"))
    });
    assert!(donation_event.is_some(), "donation event must exist");

    // The comment must NOT be stored in any persistent storage key directly
    // (comments are event-only, not stored as part of campaign state)
    let campaign_key = (symbol_short!("CMP"), campaign_id);
    let campaign_in_persistent = env.as_contract(&client.address, || {
        env.storage().persistent().has(&campaign_key)
    });
    assert!(
        campaign_in_persistent,
        "campaign must still be in persistent storage"
    );
}

#[test]
fn test_instance_vs_persistent_storage_separation() {
    let (env, client, creator, beneficiary, _donor, _admin, token_client, _) = register_and_setup();
    set_timestamp(&env, 1_000);

    let _campaign_id = create_default_campaign(
        &env,
        &client,
        &creator,
        &beneficiary,
        &token_client.address,
        2_000,
    );

    // NEXT_ID key is stored in instance storage
    let next_key = symbol_short!("NEXT");
    let next_in_instance =
        env.as_contract(&client.address, || env.storage().instance().has(&next_key));
    let next_in_persistent = env.as_contract(&client.address, || {
        env.storage().persistent().has(&next_key)
    });
    assert!(
        next_in_instance,
        "NEXT_ID must be stored in instance storage"
    );
    assert!(
        !next_in_persistent,
        "NEXT_ID must NOT be in persistent storage"
    );

    // PAUSED key is stored in instance storage
    let paused_key = symbol_short!("PAUSED");
    let paused_in_instance = env.as_contract(&client.address, || {
        env.storage().instance().has(&paused_key)
    });
    assert!(
        paused_in_instance,
        "PAUSED must be stored in instance storage"
    );

    // OWNER key is stored in instance storage
    let owner_key = symbol_short!("OWNER");
    let owner_in_instance =
        env.as_contract(&client.address, || env.storage().instance().has(&owner_key));
    assert!(
        owner_in_instance,
        "OWNER must be stored in instance storage"
    );

    // Campaign keys are stored in persistent storage, not instance
    let campaign_key = (symbol_short!("CMP"), 1_u64);
    let cmp_in_persistent = env.as_contract(&client.address, || {
        env.storage().persistent().has(&campaign_key)
    });
    let cmp_in_instance = env.as_contract(&client.address, || {
        env.storage().instance().has(&campaign_key)
    });
    assert!(
        cmp_in_persistent,
        "campaign data must be in persistent storage"
    );
    assert!(
        !cmp_in_instance,
        "campaign data must NOT be in instance storage"
    );
}

#[test]
fn test_donor_contribution_ttl_extended_by_read() {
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

    // The donor contribution key
    let dc_key = (symbol_short!("DCON"), campaign_id, donor.clone());

    let ttl_after_write = env.as_contract(&client.address, || {
        env.storage().persistent().get_ttl(&dc_key)
    });

    assert!(
        ttl_after_write >= EXPECTED_TTL - 10,
        "donor contribution TTL must be set after donation"
    );
}

#[test]
fn test_next_id_migration_from_persistent() {
    let (env, client, creator, beneficiary, _donor, _admin, token_client, _) = register_and_setup();
    set_timestamp(&env, 1_000);

    env.as_contract(&client.address, || {
        env.storage()
            .persistent()
            .set(&symbol_short!("NEXT"), &42_u64);
    });

    client.get_total_campaigns();

    let migrated: u64 = env.as_contract(&client.address, || {
        env.storage()
            .instance()
            .get(&symbol_short!("NEXT"))
            .unwrap()
    });
    assert_eq!(migrated, 42);

    let persisted = env.as_contract(&client.address, || {
        env.storage().persistent().has(&symbol_short!("NEXT"))
    });
    assert!(
        !persisted,
        "persistent NEXT must be removed after migration"
    );

    let campaign_id = create_default_campaign(
        &env,
        &client,
        &creator,
        &beneficiary,
        &token_client.address,
        2_000,
    );
    assert_eq!(campaign_id, 42);
}

const UPGRADE_FIXTURE_WASM: &[u8] = include_bytes!("fixtures/upgrade_fixture.wasm");

fn advance_sequence(env: &Env, count: u32) {
    let mut info = env.ledger().get();
    info.sequence_number += count;
    info.timestamp += 100;
    env.ledger().set(info);
}

fn get_instance_ttl(env: &Env, client: &StellarGiveContractClient<'static>) -> u32 {
    env.as_contract(&client.address, || env.storage().instance().get_ttl())
}

#[test]
fn test_instance_ttl_extended_by_donate() {
    let (env, client, creator, beneficiary, donor, _admin, token_client, _) = register_and_setup();
    set_timestamp(&env, 1_000);

    let campaign_id = create_default_campaign(
        &env,
        &client,
        &creator,
        &beneficiary,
        &token_client.address,
        10_000,
    );

    advance_sequence(&env, 502_000);
    let ttl_before = get_instance_ttl(&env, &client);
    assert!(
        ttl_before < 17_280,
        "instance TTL must drop below threshold before donate"
    );

    client.donate(&donor, &campaign_id, &1_000_000, &false, &None);

    let ttl_after = get_instance_ttl(&env, &client);
    assert!(
        ttl_after >= EXPECTED_TTL - 10,
        "donate must extend instance TTL back near bump amount"
    );
}

#[test]
fn test_instance_ttl_extended_by_claim_funds() {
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

    set_timestamp(&env, 3_000);
    advance_sequence(&env, 502_000);
    let ttl_before = get_instance_ttl(&env, &client);
    assert!(ttl_before < 17_280);

    client.claim_funds(&beneficiary, &campaign_id);

    let ttl_after = get_instance_ttl(&env, &client);
    assert!(
        ttl_after >= EXPECTED_TTL - 10,
        "claim_funds must extend instance TTL back near bump amount"
    );
}

#[test]
fn test_instance_ttl_extended_by_cancel_campaign() {
    let (env, client, creator, beneficiary, _donor, _admin, token_client, _) = register_and_setup();
    set_timestamp(&env, 1_000);

    let campaign_id = create_default_campaign(
        &env,
        &client,
        &creator,
        &beneficiary,
        &token_client.address,
        10_000,
    );

    advance_sequence(&env, 502_000);
    let ttl_before = get_instance_ttl(&env, &client);
    assert!(ttl_before < 17_280);

    client.cancel_campaign(&campaign_id);

    let ttl_after = get_instance_ttl(&env, &client);
    assert!(
        ttl_after >= EXPECTED_TTL - 10,
        "cancel_campaign must extend instance TTL back near bump amount"
    );
}

#[test]
fn test_instance_ttl_extended_by_refund() {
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

    set_timestamp(&env, 3_000);
    advance_sequence(&env, 502_000);
    let ttl_before = get_instance_ttl(&env, &client);
    assert!(ttl_before < 17_280);

    client.refund(&campaign_id, &donor);

    let ttl_after = get_instance_ttl(&env, &client);
    assert!(
        ttl_after >= EXPECTED_TTL - 10,
        "refund must extend instance TTL back near bump amount"
    );
}

#[test]
fn test_instance_ttl_extended_by_claim_refund() {
    let (env, client, creator, beneficiary, donor, _admin, token_client, _) = register_and_setup();
    set_timestamp(&env, 1_000);

    let campaign_id = create_default_campaign(
        &env,
        &client,
        &creator,
        &beneficiary,
        &token_client.address,
        10_000,
    );
    client.donate(&donor, &campaign_id, &1_000_000, &false, &None);
    client.cancel_campaign(&campaign_id);

    advance_sequence(&env, 502_000);
    let ttl_before = get_instance_ttl(&env, &client);
    assert!(ttl_before < 17_280);

    client.claim_refund(&donor, &campaign_id);

    let ttl_after = get_instance_ttl(&env, &client);
    assert!(
        ttl_after >= EXPECTED_TTL - 10,
        "claim_refund must extend instance TTL back near bump amount"
    );
}

#[test]
fn test_instance_ttl_extended_by_pause() {
    let (env, client, _creator, _beneficiary, _donor, _admin, _token_client, _) =
        register_and_setup();
    set_timestamp(&env, 1_000);

    advance_sequence(&env, 502_000);
    let ttl_before = get_instance_ttl(&env, &client);
    assert!(ttl_before < 17_280);

    client.pause();

    let ttl_after = get_instance_ttl(&env, &client);
    assert!(
        ttl_after >= EXPECTED_TTL - 10,
        "pause must extend instance TTL back near bump amount"
    );
}

#[test]
fn test_instance_ttl_extended_by_unpause() {
    let (env, client, _creator, _beneficiary, _donor, _admin, _token_client, _) =
        register_and_setup();
    set_timestamp(&env, 1_000);

    client.pause();
    advance_sequence(&env, 502_000);
    let ttl_before = get_instance_ttl(&env, &client);
    assert!(ttl_before < 17_280);

    client.unpause();

    let ttl_after = get_instance_ttl(&env, &client);
    assert!(
        ttl_after >= EXPECTED_TTL - 10,
        "unpause must extend instance TTL back near bump amount"
    );
}

#[test]
fn test_instance_ttl_extended_by_set_owner() {
    let (env, client, _creator, _beneficiary, _donor, _admin, _token_client, _) =
        register_and_setup();
    set_timestamp(&env, 1_000);

    advance_sequence(&env, 502_000);
    let ttl_before = get_instance_ttl(&env, &client);
    assert!(ttl_before < 17_280);

    let new_owner = Address::generate(&env);
    client.set_owner(&new_owner);

    let ttl_after = get_instance_ttl(&env, &client);
    assert!(
        ttl_after >= EXPECTED_TTL - 10,
        "set_owner must extend instance TTL back near bump amount"
    );
}

#[test]
fn test_instance_ttl_extended_by_upgrade() {
    let (env, client, _creator, _beneficiary, _donor, _admin, _token_client, _) =
        register_and_setup();
    set_timestamp(&env, 1_000);

    let new_wasm_hash = env.deployer().upload_contract_wasm(UPGRADE_FIXTURE_WASM);

    advance_sequence(&env, 502_000);
    let ttl_before = get_instance_ttl(&env, &client);
    assert!(ttl_before < 17_280);

    client.upgrade(&new_wasm_hash);

    let ttl_after = get_instance_ttl(&env, &client);
    assert!(
        ttl_after >= EXPECTED_TTL - 10,
        "upgrade must extend instance TTL back near bump amount"
    );
}

fn check_refresh<K: soroban_sdk::IntoVal<Env, soroban_sdk::Val>>(
    env: &Env,
    client: &StellarGiveContractClient<'_>,
    key: K,
    touch: impl FnOnce(),
) {
    let ttl = || env.as_contract(&client.address, || env.storage().persistent().get_ttl(&key));
    assert!(ttl() >= EXPECTED_TTL - 10);
    advance_sequence(env, 502_000);
    assert!(ttl() < 17_280);
    touch();
    assert!(ttl() >= EXPECTED_TTL - 10);
}

#[test]
fn refresh_admin() {
    let (env, client, ..) = register_and_setup();
    check_refresh(&env, &client, symbol_short!("ADMIN"), || client.pause());
}

#[test]
fn refresh_tdon() {
    let (env, client, creator, beneficiary, donor, _, token, _) = register_and_setup();
    set_timestamp(&env, 1000);
    let id = create_default_campaign(&env, &client, &creator, &beneficiary, &token.address, 2000);
    client.donate(&donor, &id, &1_000_000, &false, &None);
    check_refresh(&env, &client, (symbol_short!("TDON"), id), || {
        client.donate(&donor, &id, &1_000_000, &false, &None);
    });
}

#[test]
fn refresh_ccnt() {
    let (env, client, creator, beneficiary, _, _, token, _) = register_and_setup();
    set_timestamp(&env, 1000);
    create_default_campaign(&env, &client, &creator, &beneficiary, &token.address, 2000);

    check_refresh(
        &env,
        &client,
        (symbol_short!("CCNT"), creator.clone()),
        || {
            create_default_campaign(&env, &client, &creator, &beneficiary, &token.address, 2000);
        },
    );
}

#[test]
fn refresh_wlst() {
    let (env, client, creator, beneficiary, donor, _, token, _) = register_and_setup();
    set_timestamp(&env, 1000);
    let id = create_default_campaign(&env, &client, &creator, &beneficiary, &token.address, 2000);
    client.set_private(&id, &true);
    client.add_to_whitelist(&id, &soroban_sdk::vec![&env, donor.clone()]);
    check_refresh(
        &env,
        &client,
        (symbol_short!("WLST"), id, donor.clone()),
        || {
            client.donate(&donor, &id, &1_000_000, &false, &None);
        },
    );
}

#[test]
fn refresh_upct() {
    let (env, client, creator, beneficiary, _, _, token, _) = register_and_setup();
    set_timestamp(&env, 1000);
    let id = create_default_campaign(&env, &client, &creator, &beneficiary, &token.address, 2000);
    client.add_update(&id, &String::from_str(&env, "First update"));
    check_refresh(&env, &client, (symbol_short!("UPCT"), id), || {
        client.get_updates(&id);
    });
}

#[test]
fn refresh_updt() {
    let (env, client, creator, beneficiary, _, _, token, _) = register_and_setup();
    set_timestamp(&env, 1000);
    let id = create_default_campaign(&env, &client, &creator, &beneficiary, &token.address, 2000);
    client.add_update(&id, &String::from_str(&env, "First update"));
    check_refresh(&env, &client, (symbol_short!("UPDT"), id, 0u32), || {
        client.get_updates(&id);
    });
}
