use soroban_sdk::{symbol_short, testutils::Address as _, Address, String};

mod helpers;
use helpers::{register_and_setup, set_timestamp, single_ben};
use stellar_give::{
    ContractError, MAX_COMMENT_LEN, MAX_DESCRIPTION_LENGTH, MAX_METADATA_URI_LEN, MIN_DONATION,
};

#[test]
fn test_long_title_rejected() {
    let (env, client, creator, beneficiary, _donor, _admin, token_client, _token_admin_client) =
        register_and_setup();
    set_timestamp(&env, 1_000);
    let bens = single_ben(&env, &beneficiary);

    // Create a title with 10,000 characters
    extern crate std;
    let mut long_title_raw = std::string::String::new();
    for _ in 0..10_000 {
        long_title_raw.push('A');
    }
    let long_title = String::from_str(&env, &long_title_raw);

    let result = client.try_create_campaign(
        &creator,
        &bens,
        &long_title,
        &String::from_str(&env, "A test campaign description."),
        &String::from_str(&env, "https://example.com/meta"),
        &symbol_short!("relief"),
        &10_000_000_i128,
        &2_000_u64,
        &token_client.address,
        &None,
    );

    assert_eq!(result, Err(Ok(ContractError::InvalidTitle)));
}

#[test]
fn test_gas_cost_max_title() {
    let (env, client, creator, beneficiary, _donor, _admin, token_client, _token_admin_client) =
        register_and_setup();
    set_timestamp(&env, 1_000);
    let bens = single_ben(&env, &beneficiary);

    // Max allowed title length is 50
    let title_50 = String::from_str(&env, "12345678901234567890123456789012345678901234567890");

    env.budget().reset_default();
    let before_cpu = env.budget().cpu_instruction_cost();
    let before_mem = env.budget().memory_bytes_cost();

    let result = client.try_create_campaign(
        &creator,
        &bens,
        &title_50,
        &String::from_str(&env, "A test campaign description."),
        &String::from_str(&env, "https://example.com/meta"),
        &symbol_short!("relief"),
        &10_000_000_i128,
        &2_000_u64,
        &token_client.address,
        &None,
    );

    let after_cpu = env.budget().cpu_instruction_cost();
    let after_mem = env.budget().memory_bytes_cost();

    assert!(result.is_ok());

    // Print results for documentation (will be visible in test output with --nocapture)
    extern crate std;
    std::println!(
        "Gas for max title (50 chars): CPU: {}, MEM: {}",
        after_cpu - before_cpu,
        after_mem - before_mem
    );
}

#[test]
fn test_unicode_title_edge_cases() {
    let (env, client, creator, beneficiary, _donor, _admin, token_client, _token_admin_client) =
        register_and_setup();
    set_timestamp(&env, 1_000);
    let bens = single_ben(&env, &beneficiary);

    let test_cases = [
        ("🎉 Campaign 🚀", "Emoji title"),
        ("مهمة إغاثة", "Arabic (RTL) title"),
        ("Camp\u{200B}aign", "Zero-width space"),
        ("汉语 Campaign", "Chinese and Latin"),
    ];

    for (raw_title, description) in test_cases {
        let title = String::from_str(&env, raw_title);
        let result = client.try_create_campaign(
            &creator,
            &bens,
            &title,
            &String::from_str(&env, "A test campaign description."),
            &String::from_str(&env, "https://example.com/meta"),
            &symbol_short!("relief"),
            &10_000_000_i128,
            &2_000_u64,
            &token_client.address,
            &None,
        );

        assert!(result.is_ok(), "Failed for {}: {}", description, raw_title);
    }
}

#[test]
fn test_get_campaigns_paged_boundaries() {
    let (env, client, creator, beneficiary, _donor, _admin, token_client, _token_admin_client) =
        register_and_setup();
    set_timestamp(&env, 1_000);
    let bens = single_ben(&env, &beneficiary);

    // Create 5 campaigns to test boundary offsets and limits
    for i in 1..=5 {
        extern crate std;
        let title_raw = std::format!("Campaign {}", i);
        let title = String::from_str(&env, &title_raw);
        client.create_campaign(
            &creator,
            &bens,
            &title,
            &String::from_str(&env, "A test campaign description."),
            &String::from_str(&env, "https://example.com/meta"),
            &symbol_short!("relief"),
            &10_000_000_i128,
            &2_000_u64,
            &token_client.address,
            &None,
        );
    }

    // 1. Test offset 0, limit 2 (first page, in-range)
    let page_1 = client.get_campaigns_paged(&0_u64, &2_u32);
    assert_eq!(page_1.len(), 2);
    assert_eq!(page_1.get(0).unwrap().id, 1);
    assert_eq!(
        page_1.get(0).unwrap().title,
        String::from_str(&env, "Campaign 1")
    );
    assert_eq!(page_1.get(1).unwrap().id, 2);
    assert_eq!(
        page_1.get(1).unwrap().title,
        String::from_str(&env, "Campaign 2")
    );

    // 2. Test in-range page (offset 2, limit 2)
    let page_2 = client.get_campaigns_paged(&2_u64, &2_u32);
    assert_eq!(page_2.len(), 2);
    assert_eq!(page_2.get(0).unwrap().id, 3);
    assert_eq!(
        page_2.get(0).unwrap().title,
        String::from_str(&env, "Campaign 3")
    );
    assert_eq!(page_2.get(1).unwrap().id, 4);
    assert_eq!(
        page_2.get(1).unwrap().title,
        String::from_str(&env, "Campaign 4")
    );

    // 3. Test partial final page (offset 4, limit 2)
    let page_3 = client.get_campaigns_paged(&4_u64, &2_u32);
    assert_eq!(page_3.len(), 1);
    assert_eq!(page_3.get(0).unwrap().id, 5);
    assert_eq!(
        page_3.get(0).unwrap().title,
        String::from_str(&env, "Campaign 5")
    );

    // 4. Test offset past the end (offset 5, limit 2) -> empty result, not an error
    let page_past = client.get_campaigns_paged(&5_u64, &2_u32);
    assert_eq!(page_past.len(), 0);

    // 5. Test offset way past the end (offset 100, limit 2) -> empty result, not an error
    let page_way_past = client.get_campaigns_paged(&100_u64, &2_u32);
    assert_eq!(page_way_past.len(), 0);

    // 6. Test limit edge value: 1 (offset 0, limit 1)
    let page_limit_1 = client.get_campaigns_paged(&0_u64, &1_u32);
    assert_eq!(page_limit_1.len(), 1);
    assert_eq!(page_limit_1.get(0).unwrap().id, 1);

    // 7. Test limit edge value: large limit (offset 0, limit 50) -> clamps to 20, returns all 5
    let page_large_limit = client.get_campaigns_paged(&0_u64, &50_u32);
    assert_eq!(page_large_limit.len(), 5);
    for i in 0..5 {
        assert_eq!(page_large_limit.get(i).unwrap().id, (i as u64) + 1);
    }

    // 8. Assert stable ordering: ascending by ID
    let all_campaigns = client.get_campaigns_paged(&0_u64, &20_u32);
    assert_eq!(all_campaigns.len(), 5);
    for i in 0..4 {
        assert!(all_campaigns.get(i).unwrap().id < all_campaigns.get(i + 1).unwrap().id);
    }
}

#[test]
fn test_platform_fee_overflow() {
    let (env, client, creator, beneficiary, donor, _admin, token_client, token_admin_client) =
        register_and_setup();
    set_timestamp(&env, 1_000);
    let bens = single_ben(&env, &beneficiary);

    let id = client.create_campaign(
        &creator,
        &bens,
        &String::from_str(&env, "Fee Overflow"),
        &String::from_str(&env, "Desc"),
        &String::from_str(&env, "https://example.com"),
        &symbol_short!("relief"),
        &10_000_000_i128,
        &2_000_u64,
        &token_client.address,
        &None,
    );

    // A donation this large instantly funds the campaign, which triggers
    // auto-distribution inside `donate`. Distribution computes the platform fee
    // as `amount * FEE_BPS`, and here that multiplication overflows i128, so the
    // whole donation must be rejected with InvalidAmount.
    let massive_amount = (i128::MAX / 100) + 1;
    token_admin_client.mint(&donor, &massive_amount);

    let result = client.try_donate(&donor, &id, &massive_amount, &false, &None);

    assert_eq!(result, Err(Ok(ContractError::InvalidAmount)));
}

#[test]
fn test_refund_underflow_guard() {
    let (env, client, creator, beneficiary, donor, _admin, token_client, _token_admin_client) =
        register_and_setup();
    set_timestamp(&env, 1_000);
    let bens = single_ben(&env, &beneficiary);

    let id = client.create_campaign(
        &creator,
        &bens,
        &String::from_str(&env, "Underflow Guard"),
        &String::from_str(&env, "Desc"),
        &String::from_str(&env, "https://example.com"),
        &symbol_short!("relief"),
        &10_000_000_i128,
        &2_000_u64,
        &token_client.address,
        &None,
    );

    let amount = 5_000_000_i128;
    client.donate(&donor, &id, &amount, &false, &None);

    // Cancel campaign so refund can be called
    client.cancel_campaign(&id);

    // Refund correctly the first time
    client.claim_refund(&donor, &id);

    // Second refund attempt should not underflow raised_amount,
    // it should be caught by NothingToRefund because donor contribution is zeroed.
    let result = client.try_claim_refund(&donor, &id);
    assert_eq!(result, Err(Ok(ContractError::NothingToRefund)));
}

// #1150 — assert InvalidToken, InvalidUrl, and CommentTooLong errors

#[test]
fn test_invalid_token_rejected() {
    let (env, client, creator, beneficiary, _donor, _admin, _token_client, _token_admin_client) =
        register_and_setup();
    set_timestamp(&env, 1_000);
    let bens = single_ben(&env, &beneficiary);

    // Use an address that is not a token contract
    let invalid_token = Address::generate(&env);

    let result = client.try_create_campaign(
        &creator,
        &bens,
        &String::from_str(&env, "Invalid Token Campaign"),
        &String::from_str(&env, "Description"),
        &String::from_str(&env, "https://example.com"),
        &symbol_short!("relief"),
        &10_000_000_i128,
        &2_000_u64,
        &invalid_token,
        &None,
    );

    assert_eq!(result, Err(Ok(ContractError::InvalidToken)));
}

#[test]
fn test_invalid_url_rejected() {
    let (env, client, creator, beneficiary, _donor, _admin, token_client, _token_admin_client) =
        register_and_setup();
    set_timestamp(&env, 1_000);
    let bens = single_ben(&env, &beneficiary);

    let result = client.try_create_campaign(
        &creator,
        &bens,
        &String::from_str(&env, "Invalid URL Campaign"),
        &String::from_str(&env, "Description"),
        &String::from_str(&env, "not-a-valid-url"),
        &symbol_short!("relief"),
        &10_000_000_i128,
        &2_000_u64,
        &token_client.address,
        &None,
    );

    // create_campaign validates this field as the metadata URI (`ipfs://` or `https://`).
    assert_eq!(result, Err(Ok(ContractError::InvalidMetadataUri)));
}

#[test]
fn test_comment_too_long_rejected() {
    let (env, client, creator, beneficiary, donor, _admin, token_client, _token_admin_client) =
        register_and_setup();
    set_timestamp(&env, 1_000);
    let bens = single_ben(&env, &beneficiary);

    let id = client.create_campaign(
        &creator,
        &bens,
        &String::from_str(&env, "Comment Test Campaign"),
        &String::from_str(&env, "Description"),
        &String::from_str(&env, "https://example.com"),
        &symbol_short!("relief"),
        &10_000_000_i128,
        &2_000_u64,
        &token_client.address,
        &None,
    );

    // Create a comment exceeding MAX_COMMENT_LEN
    extern crate std;
    let mut long_comment_raw = std::string::String::new();
    for _ in 0..2_000 {
        long_comment_raw.push('C');
    }
    let long_comment = String::from_str(&env, &long_comment_raw);

    // The amount must clear MIN_DONATION first, otherwise InvalidAmount is returned before the
    // comment length is checked.
    let result = client.try_donate(&donor, &id, &MIN_DONATION, &false, &Some(long_comment));
    assert_eq!(result, Err(Ok(ContractError::CommentTooLong)));
}

// Exact-limit acceptance and limit + 1 rejection for comment, description and metadata URI.

/// Builds a string of `len` bytes: `prefix` followed by ASCII `'a'` padding.
fn padded(env: &soroban_sdk::Env, prefix: &str, len: u32) -> String {
    extern crate std;
    let mut raw = std::string::String::from(prefix);
    while raw.len() < len as usize {
        raw.push('a');
    }
    assert_eq!(raw.len(), len as usize);
    String::from_str(env, &raw)
}

#[test]
fn test_comment_at_max_len_accepted() {
    let (env, client, creator, beneficiary, donor, _admin, token_client, _token_admin_client) =
        register_and_setup();
    set_timestamp(&env, 1_000);
    let id = helpers::create_default_campaign(
        &env,
        &client,
        &creator,
        &beneficiary,
        &token_client.address,
        2_000,
    );

    let comment = padded(&env, "", MAX_COMMENT_LEN);
    let result = client.try_donate(&donor, &id, &MIN_DONATION, &false, &Some(comment));
    assert_eq!(result, Ok(Ok(())));
}

#[test]
fn test_comment_over_max_len_rejected() {
    let (env, client, creator, beneficiary, donor, _admin, token_client, _token_admin_client) =
        register_and_setup();
    set_timestamp(&env, 1_000);
    let id = helpers::create_default_campaign(
        &env,
        &client,
        &creator,
        &beneficiary,
        &token_client.address,
        2_000,
    );

    let comment = padded(&env, "", MAX_COMMENT_LEN + 1);
    let result = client.try_donate(&donor, &id, &MIN_DONATION, &false, &Some(comment));
    assert_eq!(result, Err(Ok(ContractError::CommentTooLong)));
}

#[test]
fn test_description_at_max_len_accepted() {
    let (env, client, creator, beneficiary, _donor, _admin, token_client, _token_admin_client) =
        register_and_setup();
    set_timestamp(&env, 1_000);
    let bens = single_ben(&env, &beneficiary);

    let result = client.try_create_campaign(
        &creator,
        &bens,
        &String::from_str(&env, "Description limit"),
        &padded(&env, "", MAX_DESCRIPTION_LENGTH),
        &String::from_str(&env, "https://example.com/meta"),
        &symbol_short!("relief"),
        &10_000_000_i128,
        &2_000_u64,
        &token_client.address,
        &None,
    );
    assert!(result.is_ok());
}

#[test]
fn test_description_over_max_len_rejected() {
    let (env, client, creator, beneficiary, _donor, _admin, token_client, _token_admin_client) =
        register_and_setup();
    set_timestamp(&env, 1_000);
    let bens = single_ben(&env, &beneficiary);

    let result = client.try_create_campaign(
        &creator,
        &bens,
        &String::from_str(&env, "Description limit"),
        &padded(&env, "", MAX_DESCRIPTION_LENGTH + 1),
        &String::from_str(&env, "https://example.com/meta"),
        &symbol_short!("relief"),
        &10_000_000_i128,
        &2_000_u64,
        &token_client.address,
        &None,
    );
    assert_eq!(result, Err(Ok(ContractError::DescriptionTooLong)));
}

#[test]
fn test_metadata_uri_at_max_len_accepted() {
    let (env, client, creator, beneficiary, _donor, _admin, token_client, _token_admin_client) =
        register_and_setup();
    set_timestamp(&env, 1_000);
    let bens = single_ben(&env, &beneficiary);

    let result = client.try_create_campaign(
        &creator,
        &bens,
        &String::from_str(&env, "URI limit"),
        &String::from_str(&env, "Description"),
        &padded(&env, "https://", MAX_METADATA_URI_LEN),
        &symbol_short!("relief"),
        &10_000_000_i128,
        &2_000_u64,
        &token_client.address,
        &None,
    );
    assert!(result.is_ok());
}

#[test]
fn test_metadata_uri_over_max_len_rejected() {
    let (env, client, creator, beneficiary, _donor, _admin, token_client, _token_admin_client) =
        register_and_setup();
    set_timestamp(&env, 1_000);
    let bens = single_ben(&env, &beneficiary);

    let result = client.try_create_campaign(
        &creator,
        &bens,
        &String::from_str(&env, "URI limit"),
        &String::from_str(&env, "Description"),
        &padded(&env, "https://", MAX_METADATA_URI_LEN + 1),
        &symbol_short!("relief"),
        &10_000_000_i128,
        &2_000_u64,
        &token_client.address,
        &None,
    );
    assert_eq!(result, Err(Ok(ContractError::MetadataUriTooLong)));
}

#[test]
fn test_length_limits_count_bytes_not_characters() {
    let (env, client, creator, beneficiary, donor, _admin, token_client, _token_admin_client) =
        register_and_setup();
    set_timestamp(&env, 1_000);
    let bens = single_ben(&env, &beneficiary);
    extern crate std;

    // 'é' is 2 bytes in UTF-8. Half the limit in characters fills the limit in bytes;
    // one more character pushes it to limit + 2 bytes while the char count stays far below.
    let multibyte =
        |n: u32| String::from_str(&env, &std::string::String::from("é").repeat(n as usize));

    // Description: MAX/2 characters == MAX bytes -> accepted.
    let ok = client.try_create_campaign(
        &creator,
        &bens,
        &String::from_str(&env, "Bytes not chars"),
        &multibyte(MAX_DESCRIPTION_LENGTH / 2),
        &String::from_str(&env, "https://example.com/meta"),
        &symbol_short!("relief"),
        &10_000_000_i128,
        &2_000_u64,
        &token_client.address,
        &None,
    );
    assert!(ok.is_ok());

    // Description: MAX/2 + 1 characters == MAX + 2 bytes -> rejected despite few characters.
    let too_long = client.try_create_campaign(
        &creator,
        &bens,
        &String::from_str(&env, "Bytes not chars"),
        &multibyte(MAX_DESCRIPTION_LENGTH / 2 + 1),
        &String::from_str(&env, "https://example.com/meta"),
        &symbol_short!("relief"),
        &10_000_000_i128,
        &2_000_u64,
        &token_client.address,
        &None,
    );
    assert_eq!(too_long, Err(Ok(ContractError::DescriptionTooLong)));

    // Comment: same rule.
    let id = ok.unwrap().unwrap();
    let comment_ok = client.try_donate(
        &donor,
        &id,
        &MIN_DONATION,
        &false,
        &Some(multibyte(MAX_COMMENT_LEN / 2)),
    );
    assert_eq!(comment_ok, Ok(Ok(())));
    let comment_long = client.try_donate(
        &donor,
        &id,
        &MIN_DONATION,
        &false,
        &Some(multibyte(MAX_COMMENT_LEN / 2 + 1)),
    );
    assert_eq!(comment_long, Err(Ok(ContractError::CommentTooLong)));
}
