import m0000 from "./20261114132133_personal_agent/migration.sql";
import m0001 from "./20261114132301_journal_append_only/migration.sql";
import m0002 from "./20261115100716_turn_traces/migration.sql";
import m0003 from "./20261115100718_turn_traces_append_only/migration.sql";
import m0004 from "./20261115141734_conversation_model_messages/migration.sql";
import m0005 from "./20261115145059_notes/migration.sql";
import m0006 from "./20261115153100_turn_progress/migration.sql";
import m0007 from "./20261115172013_notes_search/migration.sql";
import m0008 from "./20261115175723_note_links/migration.sql";
import m0009 from "./20261115183520_profile_entries/migration.sql";
import m0010 from "./20261115191148_forwarded_messages/migration.sql";
import m0011 from "./20261115225540_owner_preferences/migration.sql";
import m0012 from "./20261116000630_schedule_fired_events/migration.sql";
import m0013 from "./20261116010231_schedules/migration.sql";
import m0014 from "./20261116083044_repeating_schedules/migration.sql";
import m0015 from "./20261116152927_schedule_actions/migration.sql";
import m0016 from "./20261116183440_scheduled_task/migration.sql";
import m0017 from "./20261117074548_scheduled_task_skipped/migration.sql";
import m0018 from "./20261117090612_model_usage_budget_index/migration.sql";
import m0019 from "./20261119122949_open_loops/migration.sql";
import m0020 from "./20261119211439_proactive_messages/migration.sql";
import m0021 from "./20261120072140_quiet_hours/migration.sql";
import m0022 from "./20261120080149_proactive_outcomes/migration.sql";
import m0023 from "./20261120082644_schedule_open_loops/migration.sql";
import m0024 from "./20261120100930_less_of_this/migration.sql";
import m0025 from "./20261120110432_send_budget/migration.sql";
import m0026 from "./20261121192012_pending_approvals/migration.sql";
import m0027 from "./20261121214207_approval_answers/migration.sql";
import m0028 from "./20261122212333_pending_approval_trust_level/migration.sql";
import m0029 from "./20261122215135_pending_approval_position/migration.sql";
import m0030 from "./20261124202916_conversation_layout/migration.sql";
import m0031 from "./20261124225450_conversation_stubs/migration.sql";
import m0032 from "./20261125011648_conversation_write_back/migration.sql";
import m0033 from "./20261125013821_compaction/migration.sql";
import m0034 from "./20261125062351_prefix_cache_sessions/migration.sql";
import m0035 from "./20261125063905_prefix_cache_sessions_task_not_null/migration.sql";
import m0036 from "./20261125072556_trace_request_parts/migration.sql";
import m0037 from "./20261125072602_trace_retention_trigger/migration.sql";
import m0038 from "./20261125152925_refused_compaction_blocks/migration.sql";
import m0039 from "./20261126131445_mcp_connections/migration.sql";
import m0040 from "./20261127001448_mcp_connect_requests/migration.sql";
import m0041 from "./20261128093446_conversation_stub_steps/migration.sql";
import m0042 from "./20261128110537_auto_review/migration.sql";
import m0043 from "./20261128110721_conversation_row_trust/migration.sql";
import m0044 from "./20261128123838_source_connections/migration.sql";
import m0045 from "./20261128135434_allow_rules/migration.sql";
import m0046 from "./20261128211906_remove_allow_rules/migration.sql";
import m0047 from "./20261129010336_approval_expected_fingerprint/migration.sql";
import m0048 from "./20261129025011_approval_owner_summary/migration.sql";
import m0049 from "./20261129114214_server_questions/migration.sql";
import m0050 from "./20261130120932_approval_origin/migration.sql";
import m0051 from "./20261130131108_newest_message/migration.sql";
import m0052 from "./20261130171835_choice_proposals/migration.sql";
import m0053 from "./20261201085311_profile_entry_source/migration.sql";
import m0054 from "./20261201093307_identity_preset/migration.sql";
import m0055 from "./20261201152437_replied_to_message/migration.sql";
import m0056 from "./20261201155816_approval_risk_class/migration.sql";
import m0057 from "./20261201165654_receipts/migration.sql";
import m0058 from "./20261201173738_schedule_prompt_origin/migration.sql";
import m0059 from "./20261201173739_schedule_prompt_origin_backfill/migration.sql";
import m0060 from "./20261201173740_turn_context_start_trust_level/migration.sql";
import m0061 from "./20261201175628_prompt_origin_guard/migration.sql";
import m0062 from "./20261201190531_mcp_read_ids/migration.sql";
import m0063 from "./20261201193032_unallowed_changes/migration.sql";
import m0064 from "./20261201205206_turn_stored_inputs/migration.sql";
import m0065 from "./20261201211426_receipt_undos/migration.sql";
import m0066 from "./20261203140847_approval_short_line/migration.sql";
import m0067 from "./20261203153244_batch_approvals/migration.sql";
import m0068 from "./20261204100237_owner_cost_limits/migration.sql";
import m0069 from "./20261204110946_forget_stores/migration.sql";
import m0070 from "./20261204110953_forget_guard_triggers/migration.sql";
import m0071 from "./20261204121955_forget_plans/migration.sql";
import m0072 from "./20261204154334_channel_seam/migration.sql";
import m0073 from "./20261204204219_pairing_button_requests/migration.sql";
import m0074 from "./20261204212850_display_transcript/migration.sql";
import m0075 from "./20261204215328_owner_proof_link_items/migration.sql";
import m0076 from "./20261204221837_transcript_replies_and_documents/migration.sql";
import m0077 from "./20261204225744_display_transcript_approvals/migration.sql";
import m0078 from "./20261204231703_devices_button_requests/migration.sql";
import m0079 from "./20261206213050_routines/migration.sql";
import m0080 from "./20261206213134_check_in_write_back/migration.sql";
import m0081 from "./20261206221457_routine_states_and_revisions/migration.sql";
import m0082 from "./20261206224617_query_misses/migration.sql";
import m0083 from "./20261206232908_coaching_signals/migration.sql";
import m0084 from "./20261207000049_coaching_write_back/migration.sql";
import m0085 from "./20261207093146_approval_card_details/migration.sql";
import m0086 from "./20261207121542_approval_target_fingerprint/migration.sql";
import m0087 from "./20261208082857_approval_message_copies/migration.sql";
import m0088 from "./20261208083000_turn_target_labels/migration.sql";
import m0089 from "./20261208090612_undo_buttons/migration.sql";
import m0090 from "./20261208092745_approval_line_selection/migration.sql";
import m0091 from "./20261208094654_approval_reminder/migration.sql";
import m0092 from "./20261208140102_approval_call_class/migration.sql";
import m0093 from "./20261208174538_grants/migration.sql";
import m0094 from "./20261208183747_outbox/migration.sql";
import m0095 from "./20261208225824_files/migration.sql";
import m0096 from "./20261208225825_file_copy_triggers/migration.sql";
import m0097 from "./20261208232028_file_intake/migration.sql";
import m0098 from "./20261208235406_files_search/migration.sql";
import m0099 from "./20261208235417_transcript_file_reference/migration.sql";
import m0100 from "./20261209154007_script_runs/migration.sql";
import m0101 from "./20261209161729_script_query_misses/migration.sql";
import m0102 from "./20261209164208_script_run_reads/migration.sql";
import m0103 from "./20261209221711_background_jobs/migration.sql";
import m0104 from "./20261209225039_background_job_cards/migration.sql";
import m0105 from "./20261209233103_job_files/migration.sql";
import m0106 from "./20261209234522_background_job_stopped/migration.sql";
import m0107 from "./20261209235452_job_steering/migration.sql";
import m0108 from "./20261210000657_background_job_limits/migration.sql";
import m0109 from "./20261210080333_trace_part_removed_by_forget/migration.sql";
import m0110 from "./20261210100831_triggers/migration.sql";
import m0111 from "./20261210100841_trigger_wakes/migration.sql";
import m0112 from "./20261210103143_drop_trigger_wakes/migration.sql";
import m0113 from "./20261210103146_trigger_controls/migration.sql";
import m0114 from "./20261210103148_restore_trigger_wakes/migration.sql";
import m0115 from "./20261210105812_trigger_polls/migration.sql";
import m0116 from "./20261210111749_trigger_forget/migration.sql";
import m0117 from "./20261210114124_trigger_failures/migration.sql";
import m0118 from "./20261210114126_trigger_wake_tracker_deleted/migration.sql";
import m0119 from "./20261211151116_job_receipt_messages/migration.sql";
import m0120 from "./20261211151645_grant_bounds/migration.sql";
import m0121 from "./20261211171939_stored_scripts/migration.sql";
import m0122 from "./20261211184642_trigger_stored_script/migration.sql";
import m0123 from "./20261212021018_transcript_revision/migration.sql";
import m0124 from "./20261213113253_replaced_notes/migration.sql";
import m0125 from "./20261213113907_night_review/migration.sql";
import m0126 from "./20261213130318_profile_questions/migration.sql";
import m0127 from "./20261213130319_outcome_labels/migration.sql";
import m0128 from "./20261213141058_follow_up_habits/migration.sql";
import m0129 from "./20261213145606_night_closes_in_brief/migration.sql";
import m0130 from "./20261216115848_goal_plans/migration.sql";
import m0131 from "./20261216145223_reminder_checks/migration.sql";
import m0132 from "./20261216145919_quiet_looks/migration.sql";
import m0133 from "./20261216175219_goal_jobs/migration.sql";
import m0134 from "./20261216194416_goal_watches/migration.sql";
import m0135 from "./20261216210412_goal_lessons/migration.sql";
import m0136 from "./20261218170841_turn_context_start_reason/migration.sql";
import m0137 from "./20261221210816_own_accounts_read/migration.sql";
import m0138 from "./20261221225039_mcp_own_items/migration.sql";
import m0139 from "./20261223113815_may_hold_private_text/migration.sql";
import m0140 from "./20261223132937_own_work_preference/migration.sql";
import m0141 from "./20261223155439_job_starts/migration.sql";
import m0142 from "./20261223181403_wake_reasons/migration.sql";
import m0143 from "./20261223200532_work_log/migration.sql";
import m0144 from "./20261223205236_job_waits/migration.sql";
import m0145 from "./20261223220620_job_parts/migration.sql";
import m0146 from "./20261223234028_goal_jobs_use_the_job/migration.sql";
import m0147 from "./20261224061733_planned_jobs/migration.sql";
import m0148 from "./20261224081432_approval_record_ids/migration.sql";
import m0149 from "./20261224105521_job_pictures/migration.sql";
import m0150 from "./20261224115427_pictures_of_earlier_jobs/migration.sql";
import m0151 from "./20261224130637_changes_without_undo/migration.sql";
import m0152 from "./20261224131147_spoken_target_labels/migration.sql";
import m0153 from "./20261224142412_background_job_changes/migration.sql";
import m0154 from "./20261224163818_billy_pages/migration.sql";
import m0155 from "./20261224165510_page_of_a_card/migration.sql";
import m0156 from "./20261224174417_page_research_and_update/migration.sql";
import m0157 from "./20261224195620_salty_hemingway/migration.sql";
import m0158 from "./20261226225124_shallow_martin_li/migration.sql";
import m0159 from "./20261227105407_job_forms/migration.sql";
import m0160 from "./20261227141544_curved_zuras/migration.sql";
import m0161 from "./20261227154938_known_overlord/migration.sql";
import m0162 from "./20261227191330_form_codes/migration.sql";
import m0163 from "./20261228173510_slippery_spot/migration.sql";
import m0164 from "./20261228173514_identity_voices/migration.sql";
import m0165 from "./20261228182109_first_look/migration.sql";
import m0166 from "./20261228194033_reminder_local_time_zone/migration.sql";
import m0167 from "./20261229094846_picture_site_text/migration.sql";
import m0168 from "./20261229121015_soft_switch/migration.sql";
import m0169 from "./20261229124614_nervous_master_mold/migration.sql";
import m0170 from "./20261231135121_white_human_cannonball/migration.sql";
import m0171 from "./20261231135124_file_caption_search/migration.sql";
import m0172 from "./20270102111301_tough_the_fury/migration.sql";

export default {
  migrations: {
    "20261114132133_personal_agent": m0000,
    "20261114132301_journal_append_only": m0001,
    "20261115100716_turn_traces": m0002,
    "20261115100718_turn_traces_append_only": m0003,
    "20261115141734_conversation_model_messages": m0004,
    "20261115145059_notes": m0005,
    "20261115153100_turn_progress": m0006,
    "20261115172013_notes_search": m0007,
    "20261115175723_note_links": m0008,
    "20261115183520_profile_entries": m0009,
    "20261115191148_forwarded_messages": m0010,
    "20261115225540_owner_preferences": m0011,
    "20261116000630_schedule_fired_events": m0012,
    "20261116010231_schedules": m0013,
    "20261116083044_repeating_schedules": m0014,
    "20261116152927_schedule_actions": m0015,
    "20261116183440_scheduled_task": m0016,
    "20261117074548_scheduled_task_skipped": m0017,
    "20261117090612_model_usage_budget_index": m0018,
    "20261119122949_open_loops": m0019,
    "20261119211439_proactive_messages": m0020,
    "20261120072140_quiet_hours": m0021,
    "20261120080149_proactive_outcomes": m0022,
    "20261120082644_schedule_open_loops": m0023,
    "20261120100930_less_of_this": m0024,
    "20261120110432_send_budget": m0025,
    "20261121192012_pending_approvals": m0026,
    "20261121214207_approval_answers": m0027,
    "20261122212333_pending_approval_trust_level": m0028,
    "20261122215135_pending_approval_position": m0029,
    "20261124202916_conversation_layout": m0030,
    "20261124225450_conversation_stubs": m0031,
    "20261125011648_conversation_write_back": m0032,
    "20261125013821_compaction": m0033,
    "20261125062351_prefix_cache_sessions": m0034,
    "20261125063905_prefix_cache_sessions_task_not_null": m0035,
    "20261125072556_trace_request_parts": m0036,
    "20261125072602_trace_retention_trigger": m0037,
    "20261125152925_refused_compaction_blocks": m0038,
    "20261126131445_mcp_connections": m0039,
    "20261127001448_mcp_connect_requests": m0040,
    "20261128093446_conversation_stub_steps": m0041,
    "20261128110537_auto_review": m0042,
    "20261128110721_conversation_row_trust": m0043,
    "20261128123838_source_connections": m0044,
    "20261128135434_allow_rules": m0045,
    "20261128211906_remove_allow_rules": m0046,
    "20261129010336_approval_expected_fingerprint": m0047,
    "20261129025011_approval_owner_summary": m0048,
    "20261129114214_server_questions": m0049,
    "20261130120932_approval_origin": m0050,
    "20261130131108_newest_message": m0051,
    "20261130171835_choice_proposals": m0052,
    "20261201085311_profile_entry_source": m0053,
    "20261201093307_identity_preset": m0054,
    "20261201152437_replied_to_message": m0055,
    "20261201155816_approval_risk_class": m0056,
    "20261201165654_receipts": m0057,
    "20261201173738_schedule_prompt_origin": m0058,
    "20261201173739_schedule_prompt_origin_backfill": m0059,
    "20261201173740_turn_context_start_trust_level": m0060,
    "20261201175628_prompt_origin_guard": m0061,
    "20261201190531_mcp_read_ids": m0062,
    "20261201193032_unallowed_changes": m0063,
    "20261201205206_turn_stored_inputs": m0064,
    "20261201211426_receipt_undos": m0065,
    "20261203140847_approval_short_line": m0066,
    "20261203153244_batch_approvals": m0067,
    "20261204100237_owner_cost_limits": m0068,
    "20261204110946_forget_stores": m0069,
    "20261204110953_forget_guard_triggers": m0070,
    "20261204121955_forget_plans": m0071,
    "20261204154334_channel_seam": m0072,
    "20261204204219_pairing_button_requests": m0073,
    "20261204212850_display_transcript": m0074,
    "20261204215328_owner_proof_link_items": m0075,
    "20261204221837_transcript_replies_and_documents": m0076,
    "20261204225744_display_transcript_approvals": m0077,
    "20261204231703_devices_button_requests": m0078,
    "20261206213050_routines": m0079,
    "20261206213134_check_in_write_back": m0080,
    "20261206221457_routine_states_and_revisions": m0081,
    "20261206224617_query_misses": m0082,
    "20261206232908_coaching_signals": m0083,
    "20261207000049_coaching_write_back": m0084,
    "20261207093146_approval_card_details": m0085,
    "20261207121542_approval_target_fingerprint": m0086,
    "20261208082857_approval_message_copies": m0087,
    "20261208083000_turn_target_labels": m0088,
    "20261208090612_undo_buttons": m0089,
    "20261208092745_approval_line_selection": m0090,
    "20261208094654_approval_reminder": m0091,
    "20261208140102_approval_call_class": m0092,
    "20261208174538_grants": m0093,
    "20261208183747_outbox": m0094,
    "20261208225824_files": m0095,
    "20261208225825_file_copy_triggers": m0096,
    "20261208232028_file_intake": m0097,
    "20261208235406_files_search": m0098,
    "20261208235417_transcript_file_reference": m0099,
    "20261209154007_script_runs": m0100,
    "20261209161729_script_query_misses": m0101,
    "20261209164208_script_run_reads": m0102,
    "20261209221711_background_jobs": m0103,
    "20261209225039_background_job_cards": m0104,
    "20261209233103_job_files": m0105,
    "20261209234522_background_job_stopped": m0106,
    "20261209235452_job_steering": m0107,
    "20261210000657_background_job_limits": m0108,
    "20261210080333_trace_part_removed_by_forget": m0109,
    "20261210100831_triggers": m0110,
    "20261210100841_trigger_wakes": m0111,
    "20261210103143_drop_trigger_wakes": m0112,
    "20261210103146_trigger_controls": m0113,
    "20261210103148_restore_trigger_wakes": m0114,
    "20261210105812_trigger_polls": m0115,
    "20261210111749_trigger_forget": m0116,
    "20261210114124_trigger_failures": m0117,
    "20261210114126_trigger_wake_tracker_deleted": m0118,
    "20261211151116_job_receipt_messages": m0119,
    "20261211151645_grant_bounds": m0120,
    "20261211171939_stored_scripts": m0121,
    "20261211184642_trigger_stored_script": m0122,
    "20261212021018_transcript_revision": m0123,
    "20261213113253_replaced_notes": m0124,
    "20261213113907_night_review": m0125,
    "20261213130318_profile_questions": m0126,
    "20261213130319_outcome_labels": m0127,
    "20261213141058_follow_up_habits": m0128,
    "20261213145606_night_closes_in_brief": m0129,
    "20261216115848_goal_plans": m0130,
    "20261216145223_reminder_checks": m0131,
    "20261216145919_quiet_looks": m0132,
    "20261216175219_goal_jobs": m0133,
    "20261216194416_goal_watches": m0134,
    "20261216210412_goal_lessons": m0135,
    "20261218170841_turn_context_start_reason": m0136,
    "20261221210816_own_accounts_read": m0137,
    "20261221225039_mcp_own_items": m0138,
    "20261223113815_may_hold_private_text": m0139,
    "20261223132937_own_work_preference": m0140,
    "20261223155439_job_starts": m0141,
    "20261223181403_wake_reasons": m0142,
    "20261223200532_work_log": m0143,
    "20261223205236_job_waits": m0144,
    "20261223220620_job_parts": m0145,
    "20261223234028_goal_jobs_use_the_job": m0146,
    "20261224061733_planned_jobs": m0147,
    "20261224081432_approval_record_ids": m0148,
    "20261224105521_job_pictures": m0149,
    "20261224115427_pictures_of_earlier_jobs": m0150,
    "20261224130637_changes_without_undo": m0151,
    "20261224131147_spoken_target_labels": m0152,
    "20261224142412_background_job_changes": m0153,
    "20261224163818_billy_pages": m0154,
    "20261224165510_page_of_a_card": m0155,
    "20261224174417_page_research_and_update": m0156,
    "20261224195620_salty_hemingway": m0157,
    "20261226225124_shallow_martin_li": m0158,
    "20261227105407_job_forms": m0159,
    "20261227141544_curved_zuras": m0160,
    "20261227154938_known_overlord": m0161,
    "20261227191330_form_codes": m0162,
    "20261228173510_slippery_spot": m0163,
    "20261228173514_identity_voices": m0164,
    "20261228182109_first_look": m0165,
    "20261228194033_reminder_local_time_zone": m0166,
    "20261229094846_picture_site_text": m0167,
    "20261229121015_soft_switch": m0168,
    "20261229124614_nervous_master_mold": m0169,
    "20261231135121_white_human_cannonball": m0170,
    "20261231135124_file_caption_search": m0171,
    "20270102111301_tough_the_fury": m0172,
  },
};
