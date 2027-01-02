-- REGIONAL PORTAL ONLY. SQL 23 (2 Jan 2027): the 58 Back Office tasks of Phnom Penh are added to the KPI table of Regional
-- (from the KPI Point Matrix exported on 2 Jan 2027). The Regional Back Office tasks stay exactly as they are. Needs SQL 20.
-- Points count from 1 January 2027: older days keep 0 for these tasks, so December never changes.
-- Undo: supabase/undo/20270102_23_back_office_phnom_penh_undo.sql
begin;
set local lock_timeout = '10s';
do $c$ begin
  if to_regclass('app.kpi_rules_before_20') is null then raise exception 'SQL 23: please run Regional SQL 20 first. Nothing was changed.'; end if;
end $c$;
create temp table _bo on commit drop as select * from (values
    ('MV_HO_REG_PROCESS_POS_RETURN_TERMINATION', 'POS Terminal', 'Return & Termination', 'Process POS Return/Termination Form (Return To Stock)', 4, 'Per Submission', 'Back Office'),
    ('MV_HO_REG_PROCESS_SEND_POS_RETURN_STATUS', 'POS Terminal', 'Return & Termination', 'Process Send POS Return Status To Related Team', 2, 'Per Submission', 'Back Office'),
    ('MV_HO_REG_RECEIVE_POS_TERMINATION_REQUES', 'POS Terminal', 'Return & Termination', 'Receive POS Termination Request From Related Team', 2.7, 'Per Submission', 'Back Office'),
    ('MV_HO_REG_BACK_OFFICE_MONITORING_POS_OFF', 'POS Terminal', 'Maintenance & Support', 'Back Office Monitoring POS Offline', 20, 'Per Submission', 'Back Office'),
    ('MV_HO_REG_HANDLING_POS_INACTIVE_MAINTENA', 'POS Terminal', 'Maintenance & Support', 'Handling POS Inactive-Maintenance Project', 33, 'Per Submission', 'Back Office'),
    ('MV_HO_REG_REMOTE_CALL_POS_MAINTENANCE_PE', 'POS Terminal', 'Maintenance & Support', 'Remote-Call Pos Maintenance Per Terminal', 2, 'Per Submission', 'Back Office'),
    ('MV_HO_REG_ARRANGE_POS_INSTALLATION_SCHED', 'POS Terminal', 'Arrange Schedule', 'Arrange POS Installation Schedule And Report', 33, 'Per Submission', 'Back Office'),
    ('MV_HO_REG_ARRANGE_SCHEDULE_STANDBY_AEON', 'POS Terminal', 'Arrange Schedule', 'Arrange Schedule Standby Aeon Mall', 20, 'Per Submission', 'Back Office'),
    ('MV_HO_REG_CHECK_POS_CRITICAL_ISSUE_WITH', 'POS Terminal', 'Back Office Support', 'Check POS Critical Issue With Tech Team', 12.5, 'Per Submission', 'Back Office'),
    ('MV_HO_REG_GENERAL_SUPPORT_POS_MERCHANT', 'POS Terminal', 'Back Office Support', 'General Support POS Merchant', 3.13, 'Per Submission', 'Back Office'),
    ('MV_HO_REG_PROCESS_NEW_POS_FOR_MERCHANT', 'POS Terminal', 'Back Office Support', 'Process New POS For Merchant', 4, 'Per Submission', 'Back Office'),
    ('MV_HO_REG_TRACKING_SUPPORTING_DAILY_POS', 'POS Terminal', 'Back Office Support', 'Tracking & Supporting Daily POS Operation', 33, 'Per Submission', 'Back Office'),
    ('MV_HO_REG_CONTROL_KEEP_POS_DOCUMENT_TRAN', 'POS Terminal', 'Document Handling', 'Control/Keep POS Document & Traning Checklist', 12.5, 'Per Submission', 'Back Office'),
    ('MV_HO_REG_ARRANGE_NEW_POS_TASK_PROJECT', 'POS Terminal', 'POS Project', 'Arrange New POS Task Project', 20, 'Per Submission', 'Back Office'),
    ('MV_HO_REG_PREPARE_MONTHLY_POS_INCENTIVE', 'POS Terminal', 'Prepare Listing', 'Prepare Monthly POS Incentive List', 30, 'per task', 'Prepare Monthly POS Incentive and verify Incentive data and Eligible Criteria'),
    ('MV_HO_REG_INTRODUCTION_TO_POS_PRODUCT_KN', 'POS Terminal', 'Refresh Training', 'Introduction To POS Product, Knowledge, And Training (Internal)', 20, 'Per Submission', 'Back Office'),
    ('MV_HO_REG_PROCESS_SB_RETURN_TERMINATION', 'Sound Box', 'Return & Termination', 'Process SB Return/Termination (Return To Stock)', 4, 'Per Submission', 'Back Office'),
    ('MV_HO_REG_PROCESS_SEND_SB_RETURN_STATUS', 'Sound Box', 'Return & Termination', 'Process Send SB Return Status To Related Team', 2, 'Per Submission', 'Back Office'),
    ('MV_HO_REG_RECEIVE_SB_TERMINATION_REQUEST', 'Sound Box', 'Return & Termination', 'Receive SB Termination Request From Related Team', 2.7, 'Per Submission', 'Back Office'),
    ('MV_HO_REG_HANDLING_SB_INACTIVE_MAINTENAN', 'Sound Box', 'Maintenance & Support', 'Handling SB Inactive-Maintenance Project', 33, 'Per Submission', 'Back Office'),
    ('MV_HO_REG_REMOTE_CALL_SB_MAINTENANCE_PER', 'Sound Box', 'Maintenance & Support', 'Remote-Call SB Maintenance Per Terminal', 2, 'Per Submission', 'Back Office'),
    ('MV_HO_REG_ARRANGE_SB_INSTALLATION_SCHEDU', 'Sound Box', 'Arrange Schedule', 'Arrange SB Installation Schedule And Report', 33, 'Per Submission', 'Back Office'),
    ('MV_HO_REG_CHECK_SB_CRITICAL_ISSUE_WITH_T', 'Sound Box', 'Back Office Support', 'Check SB Critical Issue With Tech Team', 12.5, 'Per Submission', 'Back Office'),
    ('MV_HO_REG_GENERAL_SUPPORT_SB_MERCHANT', 'Sound Box', 'Back Office Support', 'General Support SB Merchant', 3.13, 'Per Submission', 'Back Office'),
    ('MV_HO_REG_PROCESS_NEW_SB_FOR_MERCHANT', 'Sound Box', 'Back Office Support', 'Process New SB For Merchant', 4, 'Per Submission', 'Back Office'),
    ('MV_HO_REG_TRACKING_SUPPORTING_DAILY_SB_O', 'Sound Box', 'Back Office Support', 'Tracking & Supporting Daily SB Operation', 33, 'Per Submission', 'Back Office'),
    ('MV_HO_REG_CONTROL_KEEP_SB_DOCUMENT_TRANI', 'Sound Box', 'Document Handling', 'Control/Keep SB Document & Traning Checklist', 12.5, 'Per Submission', 'Back Office'),
    ('MV_HO_REG_PREPARE_MONTHLY_SOUND_BOX_INCE', 'Sound Box', 'Prepare Listing', 'Prepare Monthly Sound Box Incentive List', 30, 'per task', 'Prepare Monthly Sound Box Incentive and verify Incentive data and Eligible Criteria'),
    ('MV_HO_REG_INTRODUCTION_TO_SB_PRODUCT_KNO', 'Sound Box', 'Refresh Training', 'Introduction To SB Product, Knowledge, And Training (Internal)', 20, 'Per Submission', 'Back Office'),
    ('MV_HO_REG_PROCESS_QR_TERMINATION', 'KHQR', 'Return & Termination', 'Process QR Termination', 4, 'Per Submission', 'Back Office'),
    ('MV_HO_REG_CHECK_AND_UPDATE_DATA_QR_INSTA', 'KHQR', 'Reporting', 'Check And Update Data QR Installation Project To Management Report', 10, 'Per Submission', 'Back Office'),
    ('MV_HO_REG_HANDLE_AND_RESOLVE_QR_MERCHANT', 'KHQR', 'Back Office Support', 'Handle And Resolve QR Merchant''s Complaint Or Case From Management', 10, 'Per Submission', 'Back Office'),
    ('MV_HO_REG_PROCESS_SOFT_QR_FOR_MERCHANT', 'KHQR', 'Configuration & Set Up', 'Process Soft QR For Merchant', 2, 'Per Submission', 'Back Office'),
    ('MV_HO_REG_CONTROL_KEEP_KHQR_DOCUMENT_TRA', 'KHQR', 'Document Handling', 'Control/Keep Khqr Document & Traning Checklist', 12.5, 'Per Submission', 'Back Office'),
    ('MV_HO_REG_CHECK_AND_RECEIVE_REQUEST_REPR', 'KHQR', 'Prepare Listing', 'Check And Receive Request Reprint Qr (Email,Geo Analytic And Telegram )', 2, 'Per Submission', 'Back Office'),
    ('MV_HO_REG_GIANT_QR_PROCESSING_AND_MANAGI', 'KHQR', 'Prepare Listing', 'Giant QR Processing And Managing Report', 5, 'Per Submission', 'Back Office'),
    ('MV_HO_REG_PREPARE_MONTHLY_KHQR_INCENTIVE', 'KHQR', 'Prepare Listing', 'Prepare Monthly KHQR Incentive List', 30, 'per task', 'Prepare Monthly KHQR Incentive and verify Incentive data and Eligible Criteria'),
    ('MV_HO_REG_PREPARE_NEW_QR_PRINTING_LIST', 'KHQR', 'Prepare Listing', 'Prepare New QR Printing List', 20, 'Per Submission', 'Back Office'),
    ('MV_HO_REG_RE_ARRANGE_AND_MANAGE_QR_WRONG', 'KHQR', 'Prepare Listing', 'Re-Arrange And Manage QR Wrong Zone', 2, 'Per Submission', 'Back Office'),
    ('MV_HO_REG_INTRODUCTION_TO_KHQR_PRODUCT_K', 'KHQR', 'Refresh Training', 'Introduction To Khqr Product, Knowledge, And Training (Internal)', 20, 'Per Submission', 'Back Office'),
    ('MV_HO_REG_REVIEW_CALL_SURVEY_QUALITY_QR', 'KHQR', 'Survey', 'Review / Call Survey Quality Qr Installation', 2, 'Per Submission', 'Back Office'),
    ('MV_HO_REG_FOLLOW_UP_PENDING_CREDIT_CARD', 'Credit Card', 'Reporting', 'Follow Up Pending Credit Card And Update Status Weekly - Staff', 8, 'Per Submission', 'Back Office'),
    ('MV_HO_REG_MERCHANT_LIST_PREPARATION_ASSI', 'Credit Card', 'Reporting', 'Merchant List Preparation & Assignment', 12.5, 'Per Submission', 'Back Office'),
    ('MV_HO_REG_UPDATE_CREDIT_CARD_RESULT_IN_M', 'Credit Card', 'Reporting', 'Update Credit Card Result In Management Report', 12.5, 'Per Submission', 'Back Office'),
    ('MV_HO_REG_CHECK_MERCHANT_S_CBC', 'Credit Card', 'Prepare Application', 'Check Merchant''S CBC', 5, 'Per Submission', 'Back Office'),
    ('MV_HO_REG_CREDIT_CARD_FORMS_PREPARATION', 'Credit Card', 'Prepare Application', 'Credit Card Forms Preparation', 12.5, 'Per Submission', 'Back Office'),
    ('MV_HO_REG_PREPARE_DOCUMENT_FROM_MANAGEME', 'Credit Card', 'Prepare Application', 'Prepare Document From Management Sign', 4, 'Per Submission', 'Back Office'),
    ('MV_HO_REG_PROCESS_DOCUMENT_WITH_CREDIT_C', 'Credit Card', 'Prepare Application', 'Process Document With Credit Card Processing Team', 4, 'Per Submission', 'Back Office'),
    ('MV_HO_REG_REQUEST_CHECK_ELIGIBLE_MERCHAN', 'Credit Card', 'Prepare Application', 'Request Check Eligible Merchant', 4, 'Per Submission', 'Back Office'),
    ('MV_HO_REG_SEND_TO_CSA_FOR_OPENING_CREDIT', 'Credit Card', 'Prepare Application', 'Send To CSA For Opening Credit Card Account', 4, 'Per Submission', 'Back Office'),
    ('MV_HO_REG_VB_CARD_COLLECTION_DISTRIBUTIO', 'Credit Card', 'Prepare Listing', 'VB Card Collection & Distribution', 12.5, 'Per Submission', 'Back Office'),
    ('MV_HO_REG_TRACKING_MANAGING_ALL_BOOTH_EV', 'Other', 'Reporting', 'Tracking & Managing All Booth Event Project & Report', 50, 'Per Submission', 'Back Office'),
    ('MV_HO_REG_BOOK_ITSM_CREATE_USER_MODIFY_C', 'Other', 'Request System', 'Book Itsm Create User / Modify / Create New Zone / Modify Zone In Mmp', 5, 'Per Submission', 'Back Office'),
    ('MV_HO_REG_PREPARE_ADMINISTRATION_FORM_FO', 'Other', 'Staff Records', 'Prepare Administration Form For New Staff', 10, 'per task', 'Prepare Administration Form For New Staff/ Request New Sim Card/Request Increase Sim Card Balance For Staff'),
    ('MV_HO_REG_PREPARE_APPRIASIAL_FORM_JD_AND', 'Other', 'Staff Records', 'Prepare Appriasial Form / Jd And Leave For New Staff', 10, 'per staff', 'Prepare Appriasial Form / Jd And Leave For New Staff'),
    ('MV_HO_REG_UPDATE_LEAVE_RECORD_PER_STAFF', 'Other', 'Staff Records', 'Update Leave Record (Per Staff)', 2, 'Per Submission', 'Back Office'),
    ('MV_HO_REG_PREPARE_MONTHLY_MINIAPP_INCENT', 'Other', 'Prepare Listing', 'Prepare Monthly MiniApp Incentive List', 30, 'per task', 'Prepare Monthly MiniApp Incentive and verify Incentive data and Eligible Criteria'),
    ('MV_HO_REG_SUMMARY_MEETING_MINUTE', 'Other', 'Summary Meeting', 'Summary Meeting Minute', 20, 'per task', 'Summary Meeting Minute')
  ) t(code, category, item_group, sub_category, points, unit, description);
do $i$
declare v text; n int; n0 int; h text; h1 text;
begin
  select count(*), md5(string_agg(to_jsonb(r)::text, '|' order by r.code)) into n0, h from public.kpi_point_rules r;
  select string_agg(r.code, ', ') into v from public.kpi_point_rules r join _bo b on b.code = r.code;
  if v is not null then raise exception 'SQL 23: these tasks are already in the KPI table: %. Nothing was changed.', v; end if;
  if exists (select 1 from _bo b where app.kpi_mv_code(app.ho_activity(b.code)) <> b.code or app.ho_task_region(b.code) <> 'REG') then
    raise exception 'SQL 23: a task code cannot be counted. Nothing was changed.'; end if;
  insert into public.kpi_point_rules (code, category, sub_category, item_group, points, unit, active, is_system, sort_order, description, points_history, updated_by, updated_at)
  select b.code, b.category, b.sub_category, b.item_group, b.points, b.unit, true, false, 200, b.description,
         jsonb_build_array(jsonb_build_object('until', '2027-01-01', 'points', 0)), 'SQL 23', now() from _bo b;
  get diagnostics n = row_count;
  insert into public.audit_logs (title, detail, branch_id, action, target, status)
  select 'KPI Rule Updated', b.code || ' (' || b.sub_category || ') → ' || b.points || ' pts from 1 January 2027', '100', 'KPI_RULE_SAVE', b.code, 'Success' from _bo b;
  select md5(string_agg(to_jsonb(r)::text, '|' order by r.code)) into h1 from public.kpi_point_rules r where r.updated_by is distinct from 'SQL 23';
  if n <> 58 or h1 <> h or (select count(*) from public.kpi_point_rules) <> n0 + 58 then raise exception 'SQL 23: the final check failed. Nothing was changed.'; end if;
  -- the name of one task follows Phnom Penh too
  update public.kpi_point_rules set sub_category = 'SB Battery Replacement' where code = 'SB_OP_BATTERY' and sub_category = 'Battery Replacement';
  perform app.kpi_cache_reset();
  update app.page_copy set built_at = 'epoch';
end $i$;
commit;
select count(*) filter (where updated_by = 'SQL 23') as added_from_phnom_penh, count(*) as back_office_tasks_now from public.kpi_point_rules where code like 'MV\_HO\_%';
