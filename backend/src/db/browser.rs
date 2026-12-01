//! Generic SQLite browser over the app's own connection: list/inspect tables,
//! page rows, edit cells by row key, and run raw SQL. Powers the Database view.
//!
//! Identifiers (table/column names) are never interpolated from the caller
//! unchecked: each is validated against the live schema, then quoted.

use crate::dto::{
    DbColumn, DbIndex, DbQueryResult, DbRow, DbRowsPage, DbTable, DbTableSchema,
};
use crate::error::{Error, ErrorKind};
use rusqlite::fallible_iterator::FallibleIterator;
use rusqlite::types::{Value as SqlValue, ValueRef};
use rusqlite::{Batch, Connection, OptionalExtension, params_from_iter};
use serde_json::{Map, Value};
use std::time::Instant;

/// Hard cap on rows returned by one page or one SQL console query.
pub const MAX_ROWS: i64 = 1000;

/// Key column name used for ordinary (rowid) tables.
const ROWID: &str = "rowid";

/// Database error whose message is shown to the user verbatim (this view is a
/// power tool, so the raw SQLite message is the useful one).
fn db_err(msg: impl ToString) -> Error {
    let msg = msg.to_string();
    Error::new(ErrorKind::Database, msg.clone(), &msg)
}

/// Re-wrap a rusqlite error so its message reaches the user.
fn sql_err(e: rusqlite::Error) -> Error {
    db_err(e)
}

/// Quote an identifier for SQLite: wrap in `"` and double any inner `"`.
pub fn quote_ident(name: &str) -> String {
    format!("\"{}\"", name.replace('"', "\"\""))
}

/// SQL expression for a key column: bare `rowid` (a quoted `"rowid"` could
/// resolve to a real column of that name), otherwise a quoted identifier.
fn key_expr(name: &str) -> String {
    if name == ROWID {
        ROWID.to_string()
    } else {
        quote_ident(name)
    }
}

pub fn to_json(v: ValueRef<'_>) -> Value {
    match v {
        ValueRef::Null => Value::Null,
        ValueRef::Integer(i) => Value::from(i),
        ValueRef::Real(f) => serde_json::Number::from_f64(f)
            .map(Value::Number)
            .unwrap_or_else(|| Value::String(f.to_string())),
        ValueRef::Text(t) => Value::String(String::from_utf8_lossy(t).into_owned()),
        ValueRef::Blob(b) => serde_json::json!({ "blob": b.len() }),
    }
}

pub fn from_json(v: &Value) -> Result<SqlValue, Error> {
    Ok(match v {
        Value::Null => SqlValue::Null,
        Value::Bool(b) => SqlValue::Integer(*b as i64),
        Value::Number(n) => match n.as_i64() {
            Some(i) => SqlValue::Integer(i),
            None => SqlValue::Real(n.as_f64().unwrap_or(f64::NAN)),
        },
        Value::String(s) => SqlValue::Text(s.clone()),
        _ => return Err(db_err("Only null, number and text values can be written.")),
    })
}

struct TableMeta {
    name: String,
    is_view: bool,
    without_rowid: bool,
    sql: Option<String>,
}

/// Look up a user table/view in the main schema; errors if it does not exist.
fn table_meta(conn: &Connection, table: &str) -> Result<TableMeta, Error> {
    conn.query_row(
        r"SELECT l.name, l.type, l.wr, s.sql
          FROM pragma_table_list l
          JOIN sqlite_schema s ON s.name = l.name AND s.type IN ('table', 'view')
          WHERE l.schema = 'main' AND l.name = ?1
            AND l.name NOT LIKE 'sqlite\_%' ESCAPE '\'",
        [table],
        |r| {
            Ok(TableMeta {
                name: r.get(0)?,
                is_view: r.get::<_, String>(1)? == "view",
                without_rowid: r.get::<_, i64>(2)? != 0,
                sql: r.get(3)?,
            })
        },
    )
    .optional()
    .map_err(sql_err)?
    .ok_or_else(|| db_err(format!("No such table: {table}")))
}

fn columns(conn: &Connection, table: &str) -> Result<Vec<DbColumn>, Error> {
    let mut stmt = conn
        .prepare(
            r#"SELECT cid, name, type, "notnull", dflt_value, pk
               FROM pragma_table_xinfo(?1)
               WHERE hidden <> 1
               ORDER BY cid"#,
        )
        .map_err(sql_err)?;
    let rows = stmt
        .query_map([table], |r| {
            Ok(DbColumn {
                cid: r.get(0)?,
                name: r.get(1)?,
                decl_type: r.get(2)?,
                not_null: r.get::<_, i64>(3)? != 0,
                default_value: r.get(4)?,
                pk: r.get(5)?,
            })
        })
        .map_err(sql_err)?
        .collect::<Result<Vec<_>, _>>()
        .map_err(sql_err)?;
    Ok(rows)
}

/// Columns that identify one row: `rowid` for ordinary tables, the PRIMARY KEY
/// columns (in key order) for WITHOUT ROWID tables, none for views.
fn key_columns(meta: &TableMeta, cols: &[DbColumn]) -> Vec<String> {
    if meta.is_view {
        return Vec::new();
    }
    if !meta.without_rowid {
        return vec![ROWID.to_string()];
    }
    let mut pk: Vec<&DbColumn> = cols.iter().filter(|c| c.pk > 0).collect();
    pk.sort_by_key(|c| c.pk);
    pk.into_iter().map(|c| c.name.clone()).collect()
}

/// Resolved, validated target for a write: table meta + columns + key columns.
struct WriteTarget {
    meta: TableMeta,
    cols: Vec<DbColumn>,
    keys: Vec<String>,
}

fn write_target(conn: &Connection, table: &str) -> Result<WriteTarget, Error> {
    let meta = table_meta(conn, table)?;
    if meta.is_view {
        return Err(db_err(format!("{} is a view and cannot be edited.", meta.name)));
    }
    let cols = columns(conn, table)?;
    let keys = key_columns(&meta, &cols);
    Ok(WriteTarget { meta, cols, keys })
}

impl WriteTarget {
    fn column(&self, name: &str) -> Result<&DbColumn, Error> {
        self.cols
            .iter()
            .find(|c| c.name == name)
            .ok_or_else(|| db_err(format!("No such column: {}.{name}", self.meta.name)))
    }

    /// `k1 = ?N AND k2 = ?N+1 …` with placeholders numbered from `first`.
    fn key_where(&self, first: usize) -> String {
        self.keys
            .iter()
            .enumerate()
            .map(|(i, k)| format!("{} = ?{}", key_expr(k), first + i))
            .collect::<Vec<_>>()
            .join(" AND ")
    }

    fn key_values(&self, key: &[Value]) -> Result<Vec<SqlValue>, Error> {
        if key.len() != self.keys.len() {
            return Err(db_err(format!(
                "Row key for {} needs {} value(s), got {}.",
                self.meta.name,
                self.keys.len(),
                key.len()
            )));
        }
        key.iter().map(from_json).collect()
    }
}

pub fn list_tables(conn: &Connection) -> Result<Vec<DbTable>, Error> {
    let metas = {
        let mut stmt = conn
            .prepare(
                r"SELECT l.name, l.type, l.wr, s.sql
                  FROM pragma_table_list l
                  JOIN sqlite_schema s ON s.name = l.name AND s.type IN ('table', 'view')
                  WHERE l.schema = 'main' AND l.name NOT LIKE 'sqlite\_%' ESCAPE '\'
                  ORDER BY l.type, l.name",
            )
            .map_err(sql_err)?;
        stmt.query_map([], |r| {
            Ok(TableMeta {
                name: r.get(0)?,
                is_view: r.get::<_, String>(1)? == "view",
                without_rowid: r.get::<_, i64>(2)? != 0,
                sql: r.get(3)?,
            })
        })
        .map_err(sql_err)?
        .collect::<Result<Vec<_>, _>>()
        .map_err(sql_err)?
    };

    metas
        .into_iter()
        .map(|m| {
            // A broken view (e.g. referencing a dropped table) must not hide the rest.
            let row_count = conn
                .query_row(
                    &format!("SELECT count(*) FROM {}", quote_ident(&m.name)),
                    [],
                    |r| r.get(0),
                )
                .ok();
            Ok(DbTable {
                name: m.name,
                kind: if m.is_view { "view" } else { "table" }.to_string(),
                without_rowid: m.without_rowid,
                row_count,
                sql: m.sql,
            })
        })
        .collect()
}

pub fn table_schema(conn: &Connection, table: &str) -> Result<DbTableSchema, Error> {
    let meta = table_meta(conn, table)?;
    let cols = columns(conn, table)?;

    let mut index_stmt = conn
        .prepare(
            r#"SELECT il.name, il."unique", il.origin, s.sql
               FROM pragma_index_list(?1) il
               LEFT JOIN sqlite_schema s ON s.type = 'index' AND s.name = il.name
               ORDER BY il.seq"#,
        )
        .map_err(sql_err)?;
    let mut col_stmt = conn
        .prepare("SELECT name FROM pragma_index_info(?1) ORDER BY seqno")
        .map_err(sql_err)?;

    let raw = index_stmt
        .query_map([table], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, i64>(1)? != 0,
                r.get::<_, String>(2)?,
                r.get::<_, Option<String>>(3)?,
            ))
        })
        .map_err(sql_err)?
        .collect::<Result<Vec<_>, _>>()
        .map_err(sql_err)?;

    let mut indexes = Vec::with_capacity(raw.len());
    for (name, unique, origin, sql) in raw {
        let columns = col_stmt
            .query_map([&name], |r| r.get::<_, Option<String>>(0))
            .map_err(sql_err)?
            .map(|c| c.map(|c| c.unwrap_or_else(|| "<expr>".to_string())))
            .collect::<Result<Vec<_>, _>>()
            .map_err(sql_err)?;
        indexes.push(DbIndex { name, unique, origin, columns, sql });
    }

    Ok(DbTableSchema {
        key_columns: key_columns(&meta, &cols),
        name: meta.name,
        kind: if meta.is_view { "view" } else { "table" }.to_string(),
        without_rowid: meta.without_rowid,
        sql: meta.sql,
        columns: cols,
        indexes,
    })
}

/// One page of rows. `where_clause` is raw SQL (the SQL console already allows
/// arbitrary statements, so this adds no new capability).
pub fn table_rows(
    conn: &Connection,
    table: &str,
    offset: i64,
    limit: i64,
    order_by: Option<&str>,
    desc: bool,
    where_clause: Option<&str>,
) -> Result<DbRowsPage, Error> {
    let meta = table_meta(conn, table)?;
    let cols = columns(conn, table)?;
    let keys = key_columns(&meta, &cols);
    let qt = quote_ident(&meta.name);

    let filter = match where_clause.map(str::trim).filter(|w| !w.is_empty()) {
        Some(w) => format!(" WHERE ({w}\n)"),
        None => String::new(),
    };
    let order = match order_by {
        Some(o) if o == ROWID && !meta.is_view && !meta.without_rowid => {
            format!(" ORDER BY rowid {}", if desc { "DESC" } else { "ASC" })
        }
        Some(o) => {
            if !cols.iter().any(|c| c.name == o) {
                return Err(db_err(format!("No such column: {}.{o}", meta.name)));
            }
            format!(" ORDER BY {} {}", quote_ident(o), if desc { "DESC" } else { "ASC" })
        }
        None => String::new(),
    };
    let limit = limit.clamp(1, MAX_ROWS);
    let offset = offset.max(0);

    let total: i64 = conn
        .query_row(&format!("SELECT count(*) FROM {qt}{filter}"), [], |r| r.get(0))
        .map_err(sql_err)?;

    let select_list = keys
        .iter()
        .map(|k| key_expr(k))
        .chain(cols.iter().map(|c| quote_ident(&c.name)))
        .collect::<Vec<_>>()
        .join(", ");
    let sql = format!("SELECT {select_list} FROM {qt}{filter}{order} LIMIT ?1 OFFSET ?2");
    let mut stmt = conn.prepare(&sql).map_err(sql_err)?;
    let nkeys = keys.len();
    let width = nkeys + cols.len();
    let rows = stmt
        .query_map([limit, offset], |r| {
            let mut all = (0..width)
                .map(|i| r.get_ref(i).map(to_json))
                .collect::<Result<Vec<_>, _>>()?;
            let values = all.split_off(nkeys);
            Ok(DbRow { key: all, values })
        })
        .map_err(sql_err)?
        .collect::<Result<Vec<_>, _>>()
        .map_err(sql_err)?;

    Ok(DbRowsPage {
        columns: cols.iter().map(|c| c.name.clone()).collect(),
        column_types: cols.iter().map(|c| c.decl_type.clone()).collect(),
        editable: !meta.is_view && nkeys > 0,
        key_columns: keys,
        rows,
        total,
    })
}

pub fn update_cell(
    conn: &Connection,
    table: &str,
    key: &[Value],
    column: &str,
    value: &Value,
) -> Result<usize, Error> {
    let t = write_target(conn, table)?;
    let col = t.column(column)?;
    let mut params = vec![from_json(value)?];
    params.extend(t.key_values(key)?);
    let sql = format!(
        "UPDATE {} SET {} = ?1 WHERE {}",
        quote_ident(&t.meta.name),
        quote_ident(&col.name),
        t.key_where(2)
    );
    conn.execute(&sql, params_from_iter(params)).map_err(sql_err)
}

/// Insert one row. Omitted columns take their DEFAULT. Returns the new rowid.
pub fn insert_row(conn: &Connection, table: &str, values: &Map<String, Value>) -> Result<i64, Error> {
    let t = write_target(conn, table)?;
    let qt = quote_ident(&t.meta.name);
    if values.is_empty() {
        conn.execute(&format!("INSERT INTO {qt} DEFAULT VALUES"), [])
            .map_err(sql_err)?;
    } else {
        let mut names = Vec::with_capacity(values.len());
        let mut params = Vec::with_capacity(values.len());
        for (k, v) in values {
            names.push(quote_ident(&t.column(k)?.name));
            params.push(from_json(v)?);
        }
        let placeholders = (1..=params.len())
            .map(|i| format!("?{i}"))
            .collect::<Vec<_>>()
            .join(", ");
        let sql = format!("INSERT INTO {qt} ({}) VALUES ({placeholders})", names.join(", "));
        conn.execute(&sql, params_from_iter(params)).map_err(sql_err)?;
    }
    Ok(conn.last_insert_rowid())
}

/// Delete rows by key, atomically. Returns rows deleted (excluding FK cascades).
pub fn delete_rows(conn: &mut Connection, table: &str, keys: &[Vec<Value>]) -> Result<usize, Error> {
    let t = write_target(conn, table)?;
    let sql = format!("DELETE FROM {} WHERE {}", quote_ident(&t.meta.name), t.key_where(1));
    let tx = conn.transaction().map_err(sql_err)?;
    let mut n = 0;
    {
        let mut stmt = tx.prepare(&sql).map_err(sql_err)?;
        for key in keys {
            n += stmt.execute(params_from_iter(t.key_values(key)?)).map_err(sql_err)?;
        }
    }
    tx.commit().map_err(sql_err)?;
    Ok(n)
}

/// True when every statement in `sql` is read-only. Any prepare error (syntax,
/// or a later statement referencing a table an earlier one creates) counts as
/// "may write", so the caller confirms and execution reports the real error.
pub fn sql_is_readonly(conn: &Connection, sql: &str) -> bool {
    let mut batch = Batch::new(conn, sql);
    loop {
        match batch.next() {
            Ok(Some(stmt)) if stmt.readonly() => continue,
            Ok(None) => return true,
            _ => return false,
        }
    }
}

/// Run one or more statements in a single transaction. The result set of the
/// last row-returning statement is returned (capped at `MAX_ROWS`).
pub fn execute_sql(conn: &mut Connection, sql: &str) -> Result<DbQueryResult, Error> {
    if sql.trim().is_empty() {
        return Err(db_err("Nothing to run."));
    }
    let start = Instant::now();
    let result = run_in_tx(conn, sql);
    // Never leave the shared connection mid-transaction (e.g. a user COMMIT
    // inside the script followed by BEGIN): the poll loop would break.
    if !conn.is_autocommit() {
        let _ = conn.execute_batch("ROLLBACK");
    }
    let mut out = result?;
    out.elapsed_ms = start.elapsed().as_secs_f64() * 1000.0;
    Ok(out)
}

fn run_in_tx(conn: &mut Connection, sql: &str) -> Result<DbQueryResult, Error> {
    let tx = conn.transaction().map_err(sql_err)?;
    // `changes()` is stale after DDL, so count via the running total instead.
    let changes_before = tx.total_changes();
    let mut out = DbQueryResult::default();
    {
        let mut batch = Batch::new(&tx, sql);
        while let Some(mut stmt) = batch.next().map_err(sql_err)? {
            out.statements += 1;
            let ncol = stmt.column_count();
            if ncol == 0 {
                stmt.execute([]).map_err(sql_err)?;
                continue;
            }
            let readonly = stmt.readonly();
            out.columns = stmt.column_names().into_iter().map(String::from).collect();
            out.rows.clear();
            out.truncated = false;
            let mut rows = stmt.query([]).map_err(sql_err)?;
            while let Some(r) = rows.next().map_err(sql_err)? {
                if out.rows.len() as i64 >= MAX_ROWS {
                    out.truncated = true;
                    // Writes with RETURNING must still run to completion.
                    if readonly {
                        break;
                    }
                    continue;
                }
                out.rows.push(
                    (0..ncol)
                        .map(|i| r.get_ref(i).map(to_json))
                        .collect::<Result<Vec<_>, _>>()
                        .map_err(sql_err)?,
                );
            }
        }
    }
    out.rows_affected = tx.total_changes() - changes_before;
    tx.commit().map_err(sql_err)?;
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn db() -> Connection {
        let conn = Connection::open_in_memory().unwrap();
        conn.execute_batch(
            r#"
            PRAGMA foreign_keys = ON;
            CREATE TABLE apps (id INTEGER PRIMARY KEY, name TEXT NOT NULL, "we""ird" TEXT DEFAULT 'x');
            CREATE TABLE samples (app_id INTEGER NOT NULL REFERENCES apps(id) ON DELETE CASCADE,
                                  ts INTEGER NOT NULL, v REAL, PRIMARY KEY (app_id, ts)) WITHOUT ROWID;
            CREATE INDEX idx_samples_ts ON samples(ts);
            CREATE VIEW app_names AS SELECT name FROM apps;
            INSERT INTO apps (id, name) VALUES (1, 'a'), (2, 'b'), (3, 'c');
            INSERT INTO samples VALUES (1, 10, 1.5), (1, 20, 2.5), (2, 10, NULL);
            "#,
        )
        .unwrap();
        conn
    }

    #[test]
    fn quotes_identifiers() {
        assert_eq!(quote_ident("a"), r#""a""#);
        assert_eq!(quote_ident(r#"we"ird"#), r#""we""ird""#);
    }

    #[test]
    fn value_round_trip() {
        for v in [json!(null), json!(5), json!(-1.25), json!("hi")] {
            let sql = from_json(&v).unwrap();
            assert_eq!(to_json(ValueRef::from(&sql)), v);
        }
        assert_eq!(from_json(&json!(true)).unwrap(), SqlValue::Integer(1));
        assert!(from_json(&json!([1])).is_err());
        assert_eq!(to_json(ValueRef::Blob(&[1, 2, 3])), json!({ "blob": 3 }));
    }

    #[test]
    fn lists_tables_and_views() {
        let conn = db();
        let t = list_tables(&conn).unwrap();
        let names: Vec<_> = t.iter().map(|t| t.name.as_str()).collect();
        assert_eq!(names, ["apps", "samples", "app_names"]);
        assert_eq!(t[0].row_count, Some(3));
        assert!(t[1].without_rowid);
        assert_eq!(t[2].kind, "view");
    }

    #[test]
    fn schema_has_keys_and_indexes() {
        let conn = db();
        let s = table_schema(&conn, "samples").unwrap();
        assert_eq!(s.key_columns, ["app_id", "ts"]);
        let idx = s.indexes.iter().find(|i| i.name == "idx_samples_ts").unwrap();
        assert_eq!(idx.columns, ["ts"]);
        assert_eq!(table_schema(&conn, "apps").unwrap().key_columns, ["rowid"]);
        assert!(table_schema(&conn, "app_names").unwrap().key_columns.is_empty());
    }

    #[test]
    fn rejects_unknown_identifiers() {
        let conn = db();
        assert!(table_rows(&conn, "nope", 0, 10, None, false, None).is_err());
        assert!(table_rows(&conn, "apps", 0, 10, Some("nope"), false, None).is_err());
        assert!(update_cell(&conn, "apps", &[json!(1)], "nope", &json!("x")).is_err());
        assert!(update_cell(&conn, "app_names", &[json!(1)], "name", &json!("x")).is_err());
        assert!(update_cell(&conn, "apps", &[], "name", &json!("x")).is_err());
    }

    #[test]
    fn pages_sorts_and_filters() {
        let conn = db();
        let p = table_rows(&conn, "apps", 1, 1, Some("name"), true, None).unwrap();
        assert_eq!(p.total, 3);
        assert_eq!(p.rows.len(), 1);
        assert_eq!(p.rows[0].key, [json!(2)]);
        assert_eq!(p.rows[0].values[1], json!("b"));
        assert!(p.editable);

        let p = table_rows(&conn, "samples", 0, 10, None, false, Some("v IS NULL")).unwrap();
        assert_eq!(p.total, 1);
        assert_eq!(p.rows[0].key, [json!(2), json!(10)]);

        let p = table_rows(&conn, "app_names", 0, 10, None, false, None).unwrap();
        assert!(!p.editable);
        assert!(p.rows[0].key.is_empty());
    }

    #[test]
    fn updates_by_rowid_and_composite_key() {
        let conn = db();
        assert_eq!(update_cell(&conn, "apps", &[json!(2)], r#"we"ird"#, &json!("y")).unwrap(), 1);
        let v: String = conn.query_row(r#"SELECT "we""ird" FROM apps WHERE id = 2"#, [], |r| r.get(0)).unwrap();
        assert_eq!(v, "y");

        assert_eq!(
            update_cell(&conn, "samples", &[json!(1), json!(20)], "v", &json!(null)).unwrap(),
            1
        );
        let v: Option<f64> = conn
            .query_row("SELECT v FROM samples WHERE app_id = 1 AND ts = 20", [], |r| r.get(0))
            .unwrap();
        assert_eq!(v, None);
    }

    #[test]
    fn inserts_with_defaults() {
        let conn = db();
        let mut m = Map::new();
        m.insert("name".into(), json!("d"));
        let id = insert_row(&conn, "apps", &m).unwrap();
        let w: String = conn.query_row(r#"SELECT "we""ird" FROM apps WHERE id = ?1"#, [id], |r| r.get(0)).unwrap();
        assert_eq!(w, "x");
        assert!(insert_row(&conn, "apps", &Map::new()).is_err()); // name NOT NULL
    }

    #[test]
    fn deletes_with_cascade() {
        let mut conn = db();
        assert_eq!(delete_rows(&mut conn, "apps", &[vec![json!(1)], vec![json!(3)]]).unwrap(), 2);
        let n: i64 = conn.query_row("SELECT count(*) FROM samples", [], |r| r.get(0)).unwrap();
        assert_eq!(n, 1);
        assert_eq!(delete_rows(&mut conn, "samples", &[vec![json!(2), json!(10)]]).unwrap(), 1);
    }

    #[test]
    fn detects_readonly_sql() {
        let conn = db();
        assert!(sql_is_readonly(&conn, "SELECT 1; SELECT * FROM apps"));
        assert!(!sql_is_readonly(&conn, "SELECT 1; DELETE FROM apps"));
        assert!(!sql_is_readonly(&conn, "UPDATE apps SET name = 'z'"));
        assert!(!sql_is_readonly(&conn, "SELEC nonsense"));
    }

    #[test]
    fn executes_sql() {
        let mut conn = db();
        let r = execute_sql(&mut conn, "SELECT id, name FROM apps ORDER BY id").unwrap();
        assert_eq!(r.columns, ["id", "name"]);
        assert_eq!(r.rows.len(), 3);
        assert_eq!(r.rows_affected, 0);

        let r = execute_sql(
            &mut conn,
            "CREATE TABLE t (x); INSERT INTO t VALUES (1), (2); UPDATE t SET x = x + 1; SELECT x FROM t",
        )
        .unwrap();
        assert_eq!(r.statements, 4);
        assert_eq!(r.rows_affected, 4);
        assert_eq!(r.rows, [[json!(2)], [json!(3)]]);

        let r = execute_sql(&mut conn, "DELETE FROM t RETURNING x").unwrap();
        assert_eq!(r.rows_affected, 2);
        assert_eq!(r.rows.len(), 2);
    }

    #[test]
    fn failed_script_rolls_back_and_leaves_autocommit() {
        let mut conn = db();
        assert!(execute_sql(&mut conn, "DELETE FROM samples; SELECT * FROM nope").is_err());
        let n: i64 = conn.query_row("SELECT count(*) FROM samples", [], |r| r.get(0)).unwrap();
        assert_eq!(n, 3);
        assert!(conn.is_autocommit());

        assert!(execute_sql(&mut conn, "COMMIT; BEGIN").is_err() || conn.is_autocommit());
        assert!(conn.is_autocommit());
        assert!(execute_sql(&mut conn, "  ").is_err());
    }
}
