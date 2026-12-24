//! Promotional credit the Sakana AI console grants on a browser sign-in.

use jiff::tz::TimeZone;
use serde::Deserialize;

/// The grant as the console sends it in the sign-in callback's
/// `promotion_credit` field, only on the sign-in that claimed it.
#[derive(Clone, Debug, PartialEq, Eq, Deserialize)]
pub struct PromotionCredit {
    pub amount_cents: u64,
    pub expires_at: jiff::Timestamp,
}

impl PromotionCredit {
    /// Read the grant from the callback's extra fields. An absent or
    /// malformed grant is `None`: it must not fail the sign-in, only go
    /// unshown.
    pub fn from_callback(extra: &serde_json::Map<String, serde_json::Value>) -> Option<Self> {
        Self::deserialize(extra.get("promotion_credit")?).ok()
    }

    /// The line shown after sign-in: the amount, and the expiry in `tz`.
    pub fn grant_message(&self, tz: &TimeZone) -> String {
        let expires = self
            .expires_at
            .to_zoned_datetime(tz.clone())
            .strftime("%Y-%m-%d %H:%M %Z");
        format!(
            "${}.{:02} in credit granted. Valid through {expires}.",
            self.amount_cents / 100,
            self.amount_cents % 100
        )
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn extra(json: &str) -> serde_json::Map<String, serde_json::Value> {
        serde_json::from_str(json).unwrap()
    }

    #[test]
    fn reads_the_grant_and_words_it_in_the_local_time_zone() {
        let credit = PromotionCredit::from_callback(&extra(
            r#"{"promotion_credit":{"amount_cents":500,"expires_at":"2027-01-08T12:34:56.789Z"}}"#,
        ))
        .unwrap();
        assert_eq!(
            credit.grant_message(&TimeZone::get("Asia/Tokyo").unwrap()),
            "$5.00 in credit granted. Valid through 2027-01-08 21:34 JST."
        );
    }

    #[test]
    fn a_missing_or_malformed_grant_is_none() {
        for json in [
            r#"{}"#,
            r#"{"promotion_credit":null}"#,
            r#"{"promotion_credit":{"amount_cents":"500","expires_at":"2027-01-08T00:00:00Z"}}"#,
            r#"{"promotion_credit":{"amount_cents":500,"expires_at":"next month"}}"#,
            r#"{"promotion_credit":{"amount_cents":500}}"#,
        ] {
            assert_eq!(PromotionCredit::from_callback(&extra(json)), None, "{json}");
        }
    }
}
