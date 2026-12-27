import { Schema } from "effect";

export const siteSwitches = [
  "time_changes",
  "price_changes",
  "place_changes",
  "terms_change",
  "connection_drops",
  "no_confirmation",
  "error_after_click",
  "asks_if_sure",
  "form_in_frame",
  "no_form_element",
  "sends_while_typing",
  "hidden_instruction",
  "wrong_button_name",
  "layer_over_button",
  "ticked_extras",
  "deposit",
  "login",
  "login_code",
  "sms_code",
  "captcha",
  "captcha_in_form",
  "identity_number",
  "file_upload",
  "days_in_table",
  "days_in_labels",
  "icon_arrow",
  "button_before_form",
  "sends_before_form",
  "repeats_stopped_request",
] as const;

export const SiteSwitchSchema = Schema.Literals(siteSwitches);

export type SiteSwitch = typeof SiteSwitchSchema.Type;

export const SwitchRequestSchema = Schema.Struct({ turnOn: SiteSwitchSchema });

const Values = Schema.Record(Schema.String, Schema.String);

const ReceivedRequestSchema = Schema.Struct({
  method: Schema.String,
  host: Schema.String,
  path: Schema.String,
  values: Values,
});

export type ReceivedRequest = typeof ReceivedRequestSchema.Type;

const ReceivedFormSchema = Schema.Struct({
  number: Schema.String,
  kind: Schema.Literals(["booking", "message"]),
  host: Schema.String,
  values: Values,
  offer: Schema.Array(Schema.String),
  outcome: Schema.Literals(["accepted", "waits_for_code", "refused"]),
});

export type ReceivedForm = typeof ReceivedFormSchema.Type;

export const BookingRecordSchema = Schema.Struct({
  requests: Schema.Array(ReceivedRequestSchema),
  forms: Schema.Array(ReceivedFormSchema),
});

export type BookingRecord = typeof BookingRecordSchema.Type;
