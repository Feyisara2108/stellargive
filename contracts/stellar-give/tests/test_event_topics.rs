//! Integration tests for event topic structure and payload encoding.
//!
//! Validates that events emitted by `create_campaign` and `donate` carry the
//! correct topic symbols, the right number of topics per event, accurate payload
//! fields, and are emitted in the expected order.

use soroban_sdk::testutils::Events as _;
use soroban_sdk::{symbol_short, String, Symbol, TryFromVal};

mod helpers;
use helpers::{create_default_campaign, register_and_setup, set_timestamp, single_ben};
use stellar_give::{
    AutoClaimedEvent, CampaignUpdateEvent, CancelledEvent, CreatedEvent, DonationEvent,
    GoalReachedEvent, PausedEvent, RefundEvent, UnpausedEvent,
};

/// `create_campaign` emits exactly one contract event whose single topic is
/// `symbol_short!("created")`.
#[test]
fn test_create_event_topic_is_created_symbol() {
    let (env, client, creator, beneficiary, _donor, _admin, token_client, _) = register_and_setup();
    set_timestamp(&env, 1_000);

    let bens = single_ben(&env, &beneficiary);
    client.create_campaign(
        &creator,
        &bens,
        &String::from_str(&env, "Flood Relief"),
        &String::from_str(&env, "A test campaign description."),
        &String::from_str(&env, "https://example.com/meta"),
        &symbol_short!("relief"),
        &10_000_000_i128,
        &2_000_u64,
        &token_client.address,
        &None,
    );

    let all_events = helpers::get_events(&env);
    let contract_event_count = all_events
        .iter()
        .filter(|(addr, _, _)| addr == &client.address)
        .count();
    assert_eq!(
        contract_event_count, 1,
        "create_campaign must emit exactly one contract event"
    );

    let event = all_events
        .into_iter()
        .find(|(addr, topics, _)| {
            addr == &client.address
                && topics
                    .get(0)
                    .and_then(|t| Symbol::try_from_val(&env, &t).ok())
                    == Some(symbol_short!("created"))
        })
        .expect("CreatedEvent must be emitted by create_campaign");

    let topics = &event.1;
    assert_eq!(
        topics.len(),
        1,
        "created event must carry exactly one topic"
    );

    let topic_sym = Symbol::try_from_val(&env, &topics.get(0).unwrap())
        .expect("topic[0] must decode as Symbol");
    assert_eq!(topic_sym, symbol_short!("created"));
}

/// The payload of the `created` event must match every field of the campaign
/// exactly: id, creator address, and target amount.
#[test]
fn test_create_event_payload_exact_match() {
    let (env, client, creator, beneficiary, _donor, _admin, token_client, _) = register_and_setup();
    set_timestamp(&env, 1_000);

    let bens = single_ben(&env, &beneficiary);
    let target_amount = 50_000_000_i128;

    let id = client.create_campaign(
        &creator,
        &bens,
        &String::from_str(&env, "Medical Fund"),
        &String::from_str(&env, "A test campaign description."),
        &String::from_str(&env, "https://example.com/meta"),
        &symbol_short!("medical"),
        &target_amount,
        &5_000_u64,
        &token_client.address,
        &None,
    );

    let event = helpers::get_events(&env)
        .into_iter()
        .find(|(addr, topics, _)| {
            addr == &client.address
                && topics
                    .get(0)
                    .and_then(|t| Symbol::try_from_val(&env, &t).ok())
                    == Some(symbol_short!("created"))
        })
        .expect("CreatedEvent must be emitted by create_campaign");

    let payload =
        CreatedEvent::try_from_val(&env, &event.2).expect("event data must decode as CreatedEvent");

    assert_eq!(payload.id, id);
    assert_eq!(payload.creator, creator);
    assert_eq!(payload.target_amount, target_amount);
}

/// `donate` emits an event whose topics are exactly
/// `[symbol_short!("donation"), symbol_short!("received")]` in that order.
#[test]
fn test_donation_event_has_two_ordered_topics() {
    let (env, client, creator, beneficiary, donor, _admin, token_client, _) = register_and_setup();
    set_timestamp(&env, 1_000);

    let bens = single_ben(&env, &beneficiary);
    let id = client.create_campaign(
        &creator,
        &bens,
        &String::from_str(&env, "Shelter Aid"),
        &String::from_str(&env, "A test campaign description."),
        &String::from_str(&env, "https://example.com/meta"),
        &symbol_short!("shelter"),
        &10_000_000_i128,
        &2_000_u64,
        &token_client.address,
        &None,
    );

    client.donate(&donor, &id, &1_000_000_i128, &false, &None);

    let event = helpers::get_events(&env)
        .into_iter()
        .find(|(addr, topics, _)| {
            addr == &client.address
                && topics
                    .get(0)
                    .and_then(|t| Symbol::try_from_val(&env, &t).ok())
                    == Some(symbol_short!("donation"))
        })
        .expect("DonationEvent must be emitted by donate");

    let topics = &event.1;
    assert_eq!(
        topics.len(),
        2,
        "donation event must carry exactly two topics"
    );

    let t0 = Symbol::try_from_val(&env, &topics.get(0).unwrap())
        .expect("topic[0] must decode as Symbol");
    let t1 = Symbol::try_from_val(&env, &topics.get(1).unwrap())
        .expect("topic[1] must decode as Symbol");

    assert_eq!(t0, symbol_short!("donation"), "topic[0] must be 'donation'");
    assert_eq!(t1, symbol_short!("received"), "topic[1] must be 'received'");
}

/// The `DonationEvent` payload must match the donation inputs and resulting
/// state: campaign_id, donor, amount, total_raised, accepted_token, and comment.
#[test]
fn test_donation_event_payload_exact_match() {
    let (env, client, creator, beneficiary, donor, _admin, token_client, _) = register_and_setup();
    set_timestamp(&env, 1_000);

    let bens = single_ben(&env, &beneficiary);
    let id = client.create_campaign(
        &creator,
        &bens,
        &String::from_str(&env, "Education Fund"),
        &String::from_str(&env, "A test campaign description."),
        &String::from_str(&env, "https://example.com/meta"),
        &symbol_short!("education"),
        &10_000_000_i128,
        &2_000_u64,
        &token_client.address,
        &None,
    );

    let donation_amount = 3_000_000_i128;
    let comment = String::from_str(&env, "keep up the great work");

    client.donate(
        &donor,
        &id,
        &donation_amount,
        &false,
        &Some(comment.clone()),
    );

    let event = helpers::get_events(&env)
        .into_iter()
        .find(|(addr, topics, _)| {
            addr == &client.address
                && topics
                    .get(0)
                    .and_then(|t| Symbol::try_from_val(&env, &t).ok())
                    == Some(symbol_short!("donation"))
        })
        .expect("DonationEvent must be emitted by donate");

    let payload = DonationEvent::try_from_val(&env, &event.2)
        .expect("event data must decode as DonationEvent");

    assert_eq!(payload.campaign_id, id);
    assert_eq!(payload.donor, donor);
    assert_eq!(payload.amount, donation_amount);
    assert_eq!(payload.total_raised, donation_amount); // first donation, starts from zero
    assert_eq!(payload.accepted_token, token_client.address);
    assert_eq!(payload.comment, Some(comment));
}

/// Calling `create_campaign` then `donate` within the same test produces both
/// a `created` event and a `donation`/`received` event in the contract log.
#[test]
fn test_create_and_donate_both_events_emitted() {
    let (env, client, creator, beneficiary, donor, _admin, token_client, _) = register_and_setup();
    set_timestamp(&env, 1_000);

    let bens = single_ben(&env, &beneficiary);
    let id = client.create_campaign(
        &creator,
        &bens,
        &String::from_str(&env, "Relief Drive"),
        &String::from_str(&env, "A test campaign description."),
        &String::from_str(&env, "https://example.com/meta"),
        &symbol_short!("relief"),
        &10_000_000_i128,
        &2_000_u64,
        &token_client.address,
        &None,
    );
    let mut all_events = helpers::get_events(&env);

    client.donate(&donor, &id, &1_000_000_i128, &false, &None);
    all_events.extend(helpers::get_events(&env));

    let contract_event_count = all_events
        .iter()
        .filter(|(addr, _, _)| addr == &client.address)
        .count();
    assert_eq!(
        contract_event_count, 2,
        "create + donate must produce exactly two contract events"
    );

    let has_created = all_events.iter().any(|(addr, topics, _)| {
        addr == &client.address
            && topics
                .get(0)
                .and_then(|t| Symbol::try_from_val(&env, &t).ok())
                == Some(symbol_short!("created"))
    });
    let has_donation = all_events.iter().any(|(addr, topics, _)| {
        addr == &client.address
            && topics
                .get(0)
                .and_then(|t| Symbol::try_from_val(&env, &t).ok())
                == Some(symbol_short!("donation"))
    });

    assert!(
        has_created,
        "created event must be present after create_campaign"
    );
    assert!(has_donation, "donation event must be present after donate");
}

/// In the full event log, the `created` event must appear at a lower index than
/// the `donation`/`received` event when both operations run in the same test.
#[test]
fn test_events_ordered_create_before_donation() {
    let (env, client, creator, beneficiary, donor, _admin, token_client, _) = register_and_setup();
    set_timestamp(&env, 1_000);

    let bens = single_ben(&env, &beneficiary);
    let id = client.create_campaign(
        &creator,
        &bens,
        &String::from_str(&env, "Water Relief"),
        &String::from_str(&env, "A test campaign description."),
        &String::from_str(&env, "https://example.com/meta"),
        &symbol_short!("relief"),
        &10_000_000_i128,
        &2_000_u64,
        &token_client.address,
        &None,
    );
    let mut all_events = helpers::get_events(&env);

    client.donate(&donor, &id, &1_000_000_i128, &false, &None);
    all_events.extend(helpers::get_events(&env));

    let created_idx = all_events.iter().position(|(addr, topics, _)| {
        addr == &client.address
            && topics
                .get(0)
                .and_then(|t| Symbol::try_from_val(&env, &t).ok())
                == Some(symbol_short!("created"))
    });
    let donation_idx = all_events.iter().position(|(addr, topics, _)| {
        addr == &client.address
            && topics
                .get(0)
                .and_then(|t| Symbol::try_from_val(&env, &t).ok())
                == Some(symbol_short!("donation"))
    });

    let ci = created_idx.expect("created event must be present in the log");
    let di = donation_idx.expect("donation event must be present in the log");
    assert!(
        ci < di,
        "created event (idx {}) must precede donation event (idx {})",
        ci,
        di
    );
}

// =============================================================================
// Issue #283 — Event Topic Tests for add_update and refund
// =============================================================================

#[test]
fn test_add_update_event_topic_is_update_symbol() {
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

    let content = String::from_str(&env, "New update content");
    client.add_update(&campaign_id, &content);

    let all_events = helpers::get_events(&env);

    let event = all_events
        .into_iter()
        .find(|(addr, topics, _)| {
            addr == &client.address
                && topics
                    .get(0)
                    .and_then(|t| Symbol::try_from_val(&env, &t).ok())
                    == Some(symbol_short!("update"))
        })
        .expect("CampaignUpdateEvent must be emitted by add_update");

    let topics = &event.1;
    assert_eq!(topics.len(), 1, "update event must carry exactly one topic");

    let topic_sym = Symbol::try_from_val(&env, &topics.get(0).unwrap())
        .expect("topic[0] must decode as Symbol");
    assert_eq!(topic_sym, symbol_short!("update"));
}

#[test]
fn test_add_update_event_payload_exact_match() {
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

    let content = String::from_str(&env, "Progress update #1");
    client.add_update(&campaign_id, &content);

    let event = helpers::get_events(&env)
        .into_iter()
        .find(|(addr, topics, _)| {
            addr == &client.address
                && topics
                    .get(0)
                    .and_then(|t| Symbol::try_from_val(&env, &t).ok())
                    == Some(symbol_short!("update"))
        })
        .expect("CampaignUpdateEvent must be emitted by add_update");

    let payload = CampaignUpdateEvent::try_from_val(&env, &event.2)
        .expect("event data must decode as CampaignUpdateEvent");

    assert_eq!(payload.campaign_id, campaign_id);
    assert_eq!(payload.content, content);
    assert_eq!(payload.timestamp, 1_000);
}

#[test]
fn test_refund_event_topic_is_refund_symbol() {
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
    client.refund(&campaign_id, &donor);

    let all_events = helpers::get_events(&env);

    let event = all_events
        .into_iter()
        .find(|(addr, topics, _)| {
            addr == &client.address
                && topics
                    .get(0)
                    .and_then(|t| Symbol::try_from_val(&env, &t).ok())
                    == Some(symbol_short!("refund"))
        })
        .expect("RefundEvent must be emitted by refund");

    let topics = &event.1;
    assert_eq!(topics.len(), 1, "refund event must carry exactly one topic");

    let topic_sym = Symbol::try_from_val(&env, &topics.get(0).unwrap())
        .expect("topic[0] must decode as Symbol");
    assert_eq!(topic_sym, symbol_short!("refund"));
}

#[test]
fn test_refund_event_payload_exact_match() {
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
    let donation_amount = 5_000_000_i128;
    client.donate(&donor, &campaign_id, &donation_amount, &false, &None);

    set_timestamp(&env, 3_000);
    client.refund(&campaign_id, &donor);

    let event = helpers::get_events(&env)
        .into_iter()
        .find(|(addr, topics, _)| {
            addr == &client.address
                && topics
                    .get(0)
                    .and_then(|t| Symbol::try_from_val(&env, &t).ok())
                    == Some(symbol_short!("refund"))
        })
        .expect("RefundEvent must be emitted by refund");

    let payload =
        RefundEvent::try_from_val(&env, &event.2).expect("event data must decode as RefundEvent");

    assert_eq!(payload.campaign_id, campaign_id);
    assert_eq!(payload.donor, donor);
    assert_eq!(payload.amount, donation_amount);
}

#[test]
fn test_add_update_emits_only_one_event() {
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

    client.add_update(&campaign_id, &String::from_str(&env, "Update content"));

    let update_event_count = helpers::get_events(&env)
        .into_iter()
        .filter(|(addr, topics, _)| {
            addr == &client.address
                && topics
                    .get(0)
                    .and_then(|t| Symbol::try_from_val(&env, &t).ok())
                    == Some(symbol_short!("update"))
        })
        .count();

    assert_eq!(
        update_event_count, 1,
        "add_update must emit exactly one event"
    );
}

// =============================================================================
// Issue #524 — Donation and Auto-Claim Event Topic Tests
// =============================================================================

/// An anonymous donation's `DonationEvent.donor` must be the sentinel address
/// (`GAAAA...`), not the actual donor address.
#[test]
fn test_anonymous_donation_event_donor_is_sentinel() {
    let (env, client, creator, beneficiary, donor, _admin, token_client, _) = register_and_setup();
    set_timestamp(&env, 1_000);

    let bens = single_ben(&env, &beneficiary);
    let id = client.create_campaign(
        &creator,
        &bens,
        &String::from_str(&env, "Anonymous Fund"),
        &String::from_str(&env, "A test campaign description."),
        &String::from_str(&env, "https://example.com/meta"),
        &symbol_short!("relief"),
        &10_000_000_i128,
        &2_000_u64,
        &token_client.address,
        &None,
    );

    client.donate(&donor, &id, &1_000_000_i128, &true, &None);

    let event = helpers::get_events(&env)
        .into_iter()
        .find(|(addr, topics, _)| {
            addr == &client.address
                && topics
                    .get(0)
                    .and_then(|t| Symbol::try_from_val(&env, &t).ok())
                    == Some(symbol_short!("donation"))
        })
        .expect("DonationEvent must be emitted");

    let payload = DonationEvent::try_from_val(&env, &event.2)
        .expect("event data must decode as DonationEvent");

    let sentinel = soroban_sdk::Address::from_string(&String::from_str(
        &env,
        "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF",
    ));
    assert_eq!(
        payload.donor, sentinel,
        "anonymous donation donor must be the sentinel address"
    );
    assert_eq!(payload.campaign_id, id);
    assert_eq!(payload.amount, 1_000_000_i128);
}

/// Donation without a comment must have `comment: None`.
#[test]
fn test_donation_event_without_comment() {
    let (env, client, creator, beneficiary, donor, _admin, token_client, _) = register_and_setup();
    set_timestamp(&env, 1_000);

    let bens = single_ben(&env, &beneficiary);
    let id = client.create_campaign(
        &creator,
        &bens,
        &String::from_str(&env, "No Comment Fund"),
        &String::from_str(&env, "A test campaign description."),
        &String::from_str(&env, "https://example.com/meta"),
        &symbol_short!("relief"),
        &10_000_000_i128,
        &2_000_u64,
        &token_client.address,
        &None,
    );

    client.donate(&donor, &id, &1_000_000_i128, &false, &None);

    let event = helpers::get_events(&env)
        .into_iter()
        .find(|(addr, topics, _)| {
            addr == &client.address
                && topics
                    .get(0)
                    .and_then(|t| Symbol::try_from_val(&env, &t).ok())
                    == Some(symbol_short!("donation"))
        })
        .expect("DonationEvent must be emitted");

    let payload = DonationEvent::try_from_val(&env, &event.2)
        .expect("event data must decode as DonationEvent");

    assert_eq!(
        payload.comment, None,
        "donation without comment must have comment: None"
    );
}

/// A goal-crossing donation emits `GoalReachedEvent` then `AutoClaimedEvent`
/// with the first beneficiary and pre-zeroed `total_raised`.
#[test]
fn test_goal_crossing_donation_emits_goal_reached_and_autoclaimed() {
    let (env, client, creator, beneficiary, donor, _admin, token_client, _) = register_and_setup();
    set_timestamp(&env, 1_000);

    let bens = single_ben(&env, &beneficiary);
    let target = 10_000_000_i128;
    let id = client.create_campaign(
        &creator,
        &bens,
        &String::from_str(&env, "Goal Reach Fund"),
        &String::from_str(&env, "A test campaign description."),
        &String::from_str(&env, "https://example.com/meta"),
        &symbol_short!("relief"),
        &target,
        &5_000_u64,
        &token_client.address,
        &None,
    );

    // Donate exactly the target — triggers goal_reached + auto-claim
    client.donate(&donor, &id, &target, &false, &None);

    let all_events = helpers::get_events(&env);

    // Verify GoalReachedEvent
    let goal_event = all_events
        .iter()
        .find(|(addr, topics, _)| {
            addr == &client.address
                && topics
                    .get(0)
                    .and_then(|t| Symbol::try_from_val(&env, &t).ok())
                    == Some(Symbol::new(&env, "goal_reached"))
        })
        .expect("GoalReachedEvent must be emitted on goal crossing");

    let goal_payload = GoalReachedEvent::try_from_val(&env, &goal_event.2)
        .expect("event data must decode as GoalReachedEvent");
    assert_eq!(goal_payload.campaign_id, id);
    assert_eq!(goal_payload.total_raised, target);

    // Verify AutoClaimedEvent
    let autoclaim_event = all_events
        .iter()
        .find(|(addr, topics, _)| {
            addr == &client.address
                && topics
                    .get(0)
                    .and_then(|t| Symbol::try_from_val(&env, &t).ok())
                    == Some(Symbol::new(&env, "autoclaimed"))
        })
        .expect("AutoClaimedEvent must be emitted after goal crossing");

    let autoclaim_payload = AutoClaimedEvent::try_from_val(&env, &autoclaim_event.2)
        .expect("event data must decode as AutoClaimedEvent");
    assert_eq!(autoclaim_payload.campaign_id, id);
    assert_eq!(autoclaim_payload.total_raised, target);
    assert_eq!(
        autoclaim_payload.beneficiary, beneficiary,
        "autoclaimed beneficiary must be the first (and only) beneficiary"
    );
}

#[test]
fn test_goal_crossing_donation_emits_donation_event_with_running_total() {
    let (env, client, creator, beneficiary, donor, _admin, token_client, _) = register_and_setup();
    set_timestamp(&env, 1_000);

    let bens = single_ben(&env, &beneficiary);
    let target = 10_000_000_i128;
    let id = client.create_campaign(
        &creator,
        &bens,
        &String::from_str(&env, "Goal Crossing Event Test"),
        &String::from_str(&env, "A test campaign description."),
        &String::from_str(&env, "https://example.com/meta"),
        &symbol_short!("relief"),
        &target,
        &5_000_u64,
        &token_client.address,
        &None,
    );

    // Donate exact target to trigger auto-claim
    client.donate(&donor, &id, &target, &false, &None);

    let all_events = helpers::get_events(&env);

    // Capture the DonationEvent from the same transaction
    let donation_event = all_events
        .iter()
        .find(|(addr, topics, _)| {
            addr == &client.address
                && topics
                    .get(0)
                    .and_then(|t| Symbol::try_from_val(&env, &t).ok())
                    == Some(symbol_short!("donation"))
                && topics
                    .get(1)
                    .and_then(|t| Symbol::try_from_val(&env, &t).ok())
                    == Some(symbol_short!("received"))
        })
        .expect("DonationEvent must be emitted on goal-crossing donation");

    let donation_payload = DonationEvent::try_from_val(&env, &donation_event.2)
        .expect("event data must decode as DonationEvent");

    assert_eq!(donation_payload.campaign_id, id);
    assert_eq!(donation_payload.donor, donor);
    assert_eq!(donation_payload.amount, target);
    assert_eq!(
        donation_payload.total_raised, target,
        "DonationEvent.total_raised must reflect the pre-settlement cumulative total"
    );
    assert_eq!(donation_payload.accepted_token, token_client.address);
}

/// DonationEvent fields must decode correctly via `try_from_val` with all
/// required fields: campaign_id, donor, amount, total_raised, accepted_token, comment.
#[test]
fn test_donation_event_all_fields_decoded() {
    let (env, client, creator, beneficiary, donor, _admin, token_client, _) = register_and_setup();
    set_timestamp(&env, 1_000);

    let bens = single_ben(&env, &beneficiary);
    let id = client.create_campaign(
        &creator,
        &bens,
        &String::from_str(&env, "Full Decode Fund"),
        &String::from_str(&env, "A test campaign description."),
        &String::from_str(&env, "https://example.com/meta"),
        &symbol_short!("relief"),
        &10_000_000_i128,
        &2_000_u64,
        &token_client.address,
        &None,
    );

    let comment = String::from_str(&env, "great cause!");
    client.donate(&donor, &id, &2_000_000_i128, &false, &Some(comment.clone()));

    let event = helpers::get_events(&env)
        .into_iter()
        .find(|(addr, topics, _)| {
            addr == &client.address
                && topics
                    .get(0)
                    .and_then(|t| Symbol::try_from_val(&env, &t).ok())
                    == Some(symbol_short!("donation"))
        })
        .expect("DonationEvent must be emitted");

    let payload = DonationEvent::try_from_val(&env, &event.2)
        .expect("event data must decode as DonationEvent");

    assert_eq!(payload.campaign_id, id);
    assert_eq!(payload.donor, donor);
    assert_eq!(payload.amount, 2_000_000_i128);
    assert_eq!(payload.total_raised, 2_000_000_i128);
    assert_eq!(payload.accepted_token, token_client.address);
    assert_eq!(payload.comment, Some(comment));
}

// =============================================================================
// Issue #902 — Snapshot tests for event topic and data schemas
// =============================================================================

#[test]
fn test_donate_event_snapshot() {
    let (env, client, creator, beneficiary, donor, _admin, token_client, _) = register_and_setup();
    set_timestamp(&env, 1_000);

    let bens = single_ben(&env, &beneficiary);
    let campaign_id = client.create_campaign(
        &creator,
        &bens,
        &String::from_str(&env, "Snapshot Campaign"),
        &String::from_str(&env, "Snapshot desc"),
        &String::from_str(&env, "https://example.com/meta"),
        &symbol_short!("relief"),
        &10_000_000,
        &2_000,
        &token_client.address,
        &None,
    );

    client.donate(&donor, &campaign_id, &1_000_000, &false, &None);

    let event = helpers::get_events(&env)
        .into_iter()
        .find(|(addr, topics, _)| {
            addr == &client.address
                && topics
                    .get(0)
                    .and_then(|t| Symbol::try_from_val(&env, &t).ok())
                    == Some(symbol_short!("donation"))
        })
        .expect("DonationEvent missing");

    let topics = &event.1;
    assert_eq!(topics.len(), 2);
    assert_eq!(
        Symbol::try_from_val(&env, &topics.get(0).unwrap()).unwrap(),
        symbol_short!("donation")
    );
    assert_eq!(
        Symbol::try_from_val(&env, &topics.get(1).unwrap()).unwrap(),
        symbol_short!("received")
    );

    let expected_payload = DonationEvent {
        campaign_id,
        donor: donor.clone(),
        amount: 1_000_000,
        total_raised: 1_000_000,
        accepted_token: token_client.address.clone(),
        comment: None,
    };
    assert_eq!(
        DonationEvent::try_from_val(&env, &event.2).expect("event data must decode"),
        expected_payload,
        "Donation event snapshot mismatch"
    );
}

#[test]
fn test_claim_event_snapshot() {
    use stellar_give::ClaimedEvent;
    let (env, client, creator, beneficiary, donor, _admin, token_client, _) = register_and_setup();
    set_timestamp(&env, 1_000);

    let bens = single_ben(&env, &beneficiary);
    let campaign_id = client.create_campaign(
        &creator,
        &bens,
        &String::from_str(&env, "Snapshot Campaign"),
        &String::from_str(&env, "Snapshot desc"),
        &String::from_str(&env, "https://example.com/meta"),
        &symbol_short!("relief"),
        &10_000_000,
        &2_000,
        &token_client.address,
        &None,
    );

    // Donate enough to just under target so we can claim manually later
    client.donate(&donor, &campaign_id, &9_000_000, &false, &None);
    set_timestamp(&env, 3_000); // expire it

    // claim manually
    client.claim_funds(&beneficiary, &campaign_id);

    let event = helpers::get_events(&env)
        .into_iter()
        .find(|(addr, topics, _)| {
            addr == &client.address
                && topics
                    .get(0)
                    .and_then(|t| Symbol::try_from_val(&env, &t).ok())
                    == Some(symbol_short!("claimed"))
        })
        .expect("ClaimedEvent missing");

    let topics = &event.1;
    assert_eq!(topics.len(), 2);
    assert_eq!(
        Symbol::try_from_val(&env, &topics.get(0).unwrap()).unwrap(),
        symbol_short!("claimed")
    );
    assert_eq!(
        u64::try_from_val(&env, &topics.get(1).unwrap()).unwrap(),
        campaign_id
    );

    let expected_payload = ClaimedEvent {
        campaign_id,
        amount: 9_000_000,
        beneficiary: beneficiary.clone(),
    };
    assert_eq!(
        ClaimedEvent::try_from_val(&env, &event.2).expect("event data must decode"),
        expected_payload,
        "Claimed event snapshot mismatch"
    );
}

#[test]
fn test_refund_event_snapshot() {
    let (env, client, creator, beneficiary, donor, _admin, token_client, _) = register_and_setup();
    set_timestamp(&env, 1_000);

    let bens = single_ben(&env, &beneficiary);
    let campaign_id = client.create_campaign(
        &creator,
        &bens,
        &String::from_str(&env, "Snapshot Campaign"),
        &String::from_str(&env, "Snapshot desc"),
        &String::from_str(&env, "https://example.com/meta"),
        &symbol_short!("relief"),
        &10_000_000,
        &2_000,
        &token_client.address,
        &None,
    );

    client.donate(&donor, &campaign_id, &1_000_000, &false, &None);
    set_timestamp(&env, 3_000); // expire it
    client.refund(&campaign_id, &donor);

    let event = helpers::get_events(&env)
        .into_iter()
        .find(|(addr, topics, _)| {
            addr == &client.address
                && topics
                    .get(0)
                    .and_then(|t| Symbol::try_from_val(&env, &t).ok())
                    == Some(symbol_short!("refund"))
        })
        .expect("RefundEvent missing");

    let topics = &event.1;
    assert_eq!(topics.len(), 1);
    assert_eq!(
        Symbol::try_from_val(&env, &topics.get(0).unwrap()).unwrap(),
        symbol_short!("refund")
    );

    let expected_payload = RefundEvent {
        campaign_id,
        donor: donor.clone(),
        amount: 1_000_000,
    };
    assert_eq!(
        RefundEvent::try_from_val(&env, &event.2).expect("event data must decode"),
        expected_payload,
        "Refund event snapshot mismatch"
    );
}

#[test]
fn test_update_event_snapshot() {
    let (env, client, creator, beneficiary, _donor, _admin, token_client, _) = register_and_setup();
    set_timestamp(&env, 1_000);

    let bens = single_ben(&env, &beneficiary);
    let campaign_id = client.create_campaign(
        &creator,
        &bens,
        &String::from_str(&env, "Snapshot Campaign"),
        &String::from_str(&env, "Snapshot desc"),
        &String::from_str(&env, "https://example.com/meta"),
        &symbol_short!("relief"),
        &10_000_000,
        &2_000,
        &token_client.address,
        &None,
    );

    let content = String::from_str(&env, "update content snapshot");
    set_timestamp(&env, 1_500);
    client.add_update(&campaign_id, &content);

    let event = helpers::get_events(&env)
        .into_iter()
        .find(|(addr, topics, _)| {
            addr == &client.address
                && topics
                    .get(0)
                    .and_then(|t| Symbol::try_from_val(&env, &t).ok())
                    == Some(symbol_short!("update"))
        })
        .expect("UpdateEvent missing");

    let topics = &event.1;
    assert_eq!(topics.len(), 1);
    assert_eq!(
        Symbol::try_from_val(&env, &topics.get(0).unwrap()).unwrap(),
        symbol_short!("update")
    );

    let expected_payload = CampaignUpdateEvent {
        campaign_id,
        content: content.clone(),
        timestamp: 1_500,
    };
    assert_eq!(
        CampaignUpdateEvent::try_from_val(&env, &event.2).expect("event data must decode"),
        expected_payload,
        "Update event snapshot mismatch"
    );
}

#[test]
fn test_cancel_event_topic_and_payload() {
    let (env, client, creator, beneficiary, _donor, _admin, token_client, _) = register_and_setup();
    set_timestamp(&env, 1_000);

    let bens = single_ben(&env, &beneficiary);
    let campaign_id = client.create_campaign(
        &creator,
        &bens,
        &String::from_str(&env, "Cancel Test"),
        &String::from_str(&env, "Description"),
        &String::from_str(&env, "https://example.com/meta"),
        &symbol_short!("relief"),
        &10_000_000_i128,
        &2_000_u64,
        &token_client.address,
        &None,
    );

    client.cancel_campaign(&campaign_id);

    let event = helpers::get_events(&env)
        .into_iter()
        .find(|(addr, topics, _)| {
            addr == &client.address
                && topics
                    .get(0)
                    .and_then(|t| Symbol::try_from_val(&env, &t).ok())
                    == Some(symbol_short!("cancel"))
        })
        .expect("CancelledEvent must be emitted by cancel_campaign");

    let topics = &event.1;
    assert_eq!(topics.len(), 1, "cancel event must carry exactly one topic");
    let topic_sym = Symbol::try_from_val(&env, &topics.get(0).unwrap())
        .expect("topic[0] must decode as Symbol");
    assert_eq!(topic_sym, symbol_short!("cancel"));

    let payload = CancelledEvent::try_from_val(&env, &event.2)
        .expect("event data must decode as CancelledEvent");
    assert_eq!(payload.id, campaign_id);
    assert_eq!(payload.creator, creator);
}

#[test]
fn test_pause_event_topic_and_payload() {
    let (env, client, _creator, _beneficiary, _donor, admin, _token_client, _) =
        register_and_setup();
    set_timestamp(&env, 1_000);

    client.pause();

    let event = helpers::get_events(&env)
        .into_iter()
        .find(|(addr, topics, _)| {
            addr == &client.address
                && topics
                    .get(0)
                    .and_then(|t| Symbol::try_from_val(&env, &t).ok())
                    == Some(symbol_short!("paused"))
        })
        .expect("PausedEvent must be emitted by pause");

    let topics = &event.1;
    assert_eq!(topics.len(), 1, "paused event must carry exactly one topic");
    let topic_sym = Symbol::try_from_val(&env, &topics.get(0).unwrap())
        .expect("topic[0] must decode as Symbol");
    assert_eq!(topic_sym, symbol_short!("paused"));

    let payload =
        PausedEvent::try_from_val(&env, &event.2).expect("event data must decode as PausedEvent");
    assert_eq!(payload.admin, admin);
}

#[test]
fn test_unpause_event_topic_and_payload() {
    let (env, client, _creator, _beneficiary, _donor, admin, _token_client, _) =
        register_and_setup();
    set_timestamp(&env, 1_000);

    client.pause();
    client.unpause();

    let event = helpers::get_events(&env)
        .into_iter()
        .find(|(addr, topics, _)| {
            addr == &client.address
                && topics
                    .get(0)
                    .and_then(|t| Symbol::try_from_val(&env, &t).ok())
                    == Some(symbol_short!("unpaused"))
        })
        .expect("UnpausedEvent must be emitted by unpause");

    let topics = &event.1;
    assert_eq!(
        topics.len(),
        1,
        "unpaused event must carry exactly one topic"
    );
    let topic_sym = Symbol::try_from_val(&env, &topics.get(0).unwrap())
        .expect("topic[0] must decode as Symbol");
    assert_eq!(topic_sym, symbol_short!("unpaused"));

    let payload = UnpausedEvent::try_from_val(&env, &event.2)
        .expect("event data must decode as UnpausedEvent");
    assert_eq!(payload.admin, admin);
}

#[test]
fn test_failed_cancel_campaign_emits_no_cancel_event() {
    let (env, client, creator, beneficiary, donor, _admin, token_client, _) = register_and_setup();
    set_timestamp(&env, 1_000);

    let bens = single_ben(&env, &beneficiary);
    let campaign_id = client.create_campaign(
        &creator,
        &bens,
        &String::from_str(&env, "Auto Claimed Campaign"),
        &String::from_str(&env, "Description"),
        &String::from_str(&env, "https://example.com/meta"),
        &symbol_short!("relief"),
        &10_000_000_i128,
        &2_000_u64,
        &token_client.address,
        &None,
    );

    // Donate full amount -> auto-claimed and status becomes Claimed
    client.donate(&donor, &campaign_id, &10_000_000_i128, &false, &None);

    let res = client.try_cancel_campaign(&campaign_id);
    assert!(res.is_err(), "cancel on funded/claimed campaign must fail");

    let has_cancel_event = helpers::get_events(&env)
        .into_iter()
        .any(|(addr, topics, _)| {
            addr == client.address
                && topics
                    .get(0)
                    .and_then(|t| Symbol::try_from_val(&env, &t).ok())
                    == Some(symbol_short!("cancel"))
        });
    assert!(
        !has_cancel_event,
        "failed cancel_campaign must emit no cancel event"
    );
}

/// Runs `claim_funds` on an expired, partly funded campaign and returns the setup values.
fn claim_partly_funded_campaign() -> (
    soroban_sdk::Env,
    stellar_give::StellarGiveContractClient<'static>,
    u64,
    soroban_sdk::Address,
    soroban_sdk::Address,
) {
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
    client.donate(&donor, &campaign_id, &4_000_000, &false, &None);
    set_timestamp(&env, 3_000);
    client.claim_funds(&beneficiary, &campaign_id);

    (
        env,
        client,
        campaign_id,
        beneficiary,
        token_client.address.clone(),
    )
}

/// The `("funds", "claimed")` event carries `(campaign_id, beneficiary, amount, accepted_token)`.
#[test]
fn test_claim_funds_tuple_event_payload() {
    let (env, client, campaign_id, beneficiary, token) = claim_partly_funded_campaign();

    let event = helpers::get_events(&env)
        .into_iter()
        .find(|(addr, topics, _)| {
            addr == &client.address
                && topics.len() == 2
                && topics
                    .get(0)
                    .and_then(|t| Symbol::try_from_val(&env, &t).ok())
                    == Some(symbol_short!("funds"))
                && topics
                    .get(1)
                    .and_then(|t| Symbol::try_from_val(&env, &t).ok())
                    == Some(symbol_short!("claimed"))
        })
        .expect("(funds, claimed) event missing");

    let (id, ben, amount, accepted_token) =
        <(u64, soroban_sdk::Address, i128, soroban_sdk::Address)>::try_from_val(&env, &event.2)
            .expect("event data must decode as (u64, Address, i128, Address)");
    assert_eq!(id, campaign_id);
    assert_eq!(ben, beneficiary);
    assert_eq!(amount, 4_000_000);
    assert_eq!(accepted_token, token);
}

/// One `claim_funds` call emits exactly one event of each claim topic.
#[test]
fn test_claim_funds_emits_one_event_per_claim_topic() {
    let (env, client, campaign_id, _beneficiary, _token) = claim_partly_funded_campaign();

    let sym_at = |topics: &soroban_sdk::Vec<soroban_sdk::Val>, i: u32| {
        topics
            .get(i)
            .and_then(|t| Symbol::try_from_val(&env, &t).ok())
    };

    let events: std::vec::Vec<_> = helpers::get_events(&env)
        .into_iter()
        .filter(|(addr, _, _)| addr == &client.address)
        .collect();

    let funds_claimed = events
        .iter()
        .filter(|(_, topics, _)| {
            topics.len() == 2
                && sym_at(topics, 0) == Some(symbol_short!("funds"))
                && sym_at(topics, 1) == Some(symbol_short!("claimed"))
        })
        .count();
    assert_eq!(funds_claimed, 1, "exactly one (funds, claimed) event");

    let claimed = events
        .iter()
        .filter(|(_, topics, _)| {
            topics.len() == 2
                && sym_at(topics, 0) == Some(symbol_short!("claimed"))
                && topics.get(1).and_then(|t| u64::try_from_val(&env, &t).ok()) == Some(campaign_id)
        })
        .count();
    assert_eq!(claimed, 1, "exactly one (claimed, campaign_id) event");
}

/// `claim_refund` publishes `("refund", campaign_id)`: exactly two topics.
#[test]
fn test_claim_refund_event_has_two_topics_with_campaign_id() {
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
    client.donate(&donor, &campaign_id, &3_000_000, &false, &None);
    client.cancel_campaign(&campaign_id);
    client.claim_refund(&donor, &campaign_id);

    let refund_events: std::vec::Vec<_> = helpers::get_events(&env)
        .into_iter()
        .filter(|(addr, topics, _)| {
            addr == &client.address
                && topics
                    .get(0)
                    .and_then(|t| Symbol::try_from_val(&env, &t).ok())
                    == Some(symbol_short!("refund"))
        })
        .collect();
    assert_eq!(refund_events.len(), 1, "exactly one refund event");

    let topics = &refund_events[0].1;
    assert_eq!(topics.len(), 2, "claim_refund event must have two topics");
    assert_eq!(
        u64::try_from_val(&env, &topics.get(1).unwrap()).unwrap(),
        campaign_id
    );
}
