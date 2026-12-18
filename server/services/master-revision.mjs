// The master-data revision tells every server whether its copy of the masters in memory is still current
// (server/services/scan-master-cache.mjs, the VLB batch page, the scan check memo, the A-Form index).
//
// Until 17 Dec 2026 it was bumped by a FOR EACH STATEMENT trigger, which fires even when the statement
// changes no row. Almost every master write is such a statement: the Pulse master sync's
// "UPDATE ... WHERE record_data IS DISTINCT FROM $1" and the "INSERT 'Delayed Reason' ... WHERE NOT EXISTS"
// of each delay remark. On the live database 5,084 of 5,165 master write statements in 16 hours changed
// nothing, and each one made every server read every master again (the Employee master alone is 35 MB):
// about 2,500 full reloads a day at 1.5 s of database time each, and every kept card check thrown away,
// which is why batch opens and card auto-saves ran slow all day.
//
// Now the revision moves only when a statement inserted, updated or deleted at least one row (or a
// TRUNCATE). PostgreSQL allows transition tables on a trigger of one event only, so there is one per event.
export const MASTER_REVISION_KEY='master-data';
export const MASTER_REVISION_TRIGGERS=['master_records_revision_insert','master_records_revision_update','master_records_revision_delete','master_records_revision_truncate'];

export const MASTER_REVISION_SQL=`
 CREATE OR REPLACE FUNCTION bump_data_revision_if_changed() RETURNS TRIGGER AS $$
 BEGIN
   IF EXISTS (SELECT 1 FROM changed_rows) THEN
     INSERT INTO data_revisions (revision_key,revision,updated_at)
       VALUES (TG_ARGV[0],2,NOW())
       ON CONFLICT (revision_key) DO UPDATE
         SET revision=data_revisions.revision+1,updated_at=NOW();
   END IF;
   RETURN NULL;
 END;
 $$ LANGUAGE plpgsql;
 DROP TRIGGER IF EXISTS master_records_revision_trigger ON master_records;
 CREATE OR REPLACE TRIGGER master_records_revision_insert
   AFTER INSERT ON master_records REFERENCING NEW TABLE AS changed_rows
   FOR EACH STATEMENT EXECUTE FUNCTION bump_data_revision_if_changed('${MASTER_REVISION_KEY}');
 CREATE OR REPLACE TRIGGER master_records_revision_update
   AFTER UPDATE ON master_records REFERENCING NEW TABLE AS changed_rows
   FOR EACH STATEMENT EXECUTE FUNCTION bump_data_revision_if_changed('${MASTER_REVISION_KEY}');
 CREATE OR REPLACE TRIGGER master_records_revision_delete
   AFTER DELETE ON master_records REFERENCING OLD TABLE AS changed_rows
   FOR EACH STATEMENT EXECUTE FUNCTION bump_data_revision_if_changed('${MASTER_REVISION_KEY}');
 CREATE OR REPLACE TRIGGER master_records_revision_truncate
   AFTER TRUNCATE ON master_records
   FOR EACH STATEMENT EXECUTE FUNCTION bump_data_revision('${MASTER_REVISION_KEY}');
`;
