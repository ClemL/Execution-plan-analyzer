import { RULES } from "./rules";

/** One-paragraph, plain-language explanations of physical operators. */
export const OPERATOR_GLOSSARY: Record<string, string> = {
  "Adaptive Join":
    "Chooses between a hash join and nested loops at run time, after it has seen how many rows the build input really produced. Used in batch mode (SQL Server 2017+) to soften bad row estimates.",
  Assert:
    "Checks a condition for each row, such as a foreign key, a CHECK constraint or that a subquery returned at most one row, and raises an error if it fails.",
  "Batch Hash Table Build":
    "Builds the in-memory hash table for a batch-mode hash join or aggregate. It needs part of the query's memory grant.",
  Bitmap:
    "Builds a compact filter from the rows of one join input and applies it to the other input early, so rows that cannot match are discarded before the join. Common in parallel and batch-mode plans.",
  "Clustered Index Delete": "Deletes rows from the clustered index (the table itself).",
  "Clustered Index Insert": "Inserts rows into the clustered index (the table itself).",
  "Clustered Index Merge": "Applies a MERGE statement's inserts, updates and deletes to the clustered index.",
  "Clustered Index Scan":
    "Reads every row of the table in clustered-key order (or allocation order). Fine for small tables or when most rows are needed; expensive when a predicate keeps only a few rows.",
  "Clustered Index Seek":
    "Navigates the clustered index B-tree directly to the rows matching a key value or range. The cheapest way to fetch rows when the predicate matches the clustered key.",
  "Clustered Index Update": "Updates rows in the clustered index (the table itself).",
  "Columnstore Index Scan":
    "Reads compressed column segments from a columnstore index, skipping segments whose min/max values cannot match. Efficient for large analytic scans, especially in batch mode.",
  "Compute Scalar":
    "Calculates an expression (arithmetic, CASE, a function call) for each row. Usually cheap, but it hides the cost of scalar user-defined functions, which run once per row.",
  Concatenation: "Appends the rows of several inputs one after another, as in UNION ALL.",
  "Constant Scan": "Produces rows from constants in the query, or an empty row that other operators build on. It reads no table.",
  "Deleted Scan": "Reads the deleted pseudo-table inside a trigger.",
  Filter:
    "Tests each row against a predicate and passes on only the matching ones. A Filter late in the plan means rows were produced and then discarded; pushing the predicate down is usually cheaper.",
  "Hash Match":
    "Builds a hash table from one input (the build, usually the smaller) and probes it with the other. Efficient for large, unsorted inputs; needs memory from the query's grant and spills to tempdb if the grant is too small.",
  "Index Delete": "Deletes rows from a nonclustered index as part of a data change.",
  "Index Insert": "Inserts rows into a nonclustered index as part of a data change.",
  "Index Scan":
    "Reads every row of a nonclustered index. Cheaper than scanning the table when the index has fewer columns, but still reads the whole index.",
  "Index Seek":
    "Navigates a nonclustered index B-tree directly to the rows matching a key value or range. Columns the index lacks must be fetched with a Key Lookup.",
  "Index Spool":
    "Copies rows into a temporary index in tempdb so they can be searched repeatedly. An Eager Index Spool means the optimizer built, at run time, an index you could create permanently.",
  "Index Update": "Updates rows in a nonclustered index as part of a data change.",
  "Inserted Scan": "Reads the inserted pseudo-table inside a trigger.",
  "Key Lookup":
    "Fetches columns that a nonclustered index does not contain by seeking into the clustered index once per row. Cheap for a few rows, expensive at thousands; an index with INCLUDE columns removes it.",
  "Log Row Scan": "Reads the transaction log, for example for change tracking.",
  "Merge Interval": "Combines overlapping ranges into non-overlapping ones before a seek, for predicates like IN lists with variables or LIKE patterns.",
  "Merge Join":
    "Joins two inputs already sorted on the join columns by walking both in step. Very efficient when the order comes from indexes; costly when sorts have to be added to produce it.",
  "Nested Loops":
    "For each row of the outer (upper) input, runs the inner (lower) input once. The best join for small outer inputs with an indexed inner side; slow when the outer input is large.",
  "Online Index Insert": "Inserts rows into an index being built online.",
  Parallelism:
    "Moves rows between threads: Distribute Streams splits one stream into many, Repartition Streams reshuffles rows between threads, Gather Streams combines them back into one.",
  "Remote Query": "Sends a query to a linked server and receives its rows.",
  "Remote Scan": "Reads a whole table from a linked server.",
  "RID Lookup":
    "Fetches columns from a heap (a table with no clustered index) by row identifier, once per row from a nonclustered index. Expensive at volume, like a Key Lookup.",
  "Row Count Spool": "Stores rows only to count them, typically for checking existence (anti semi joins) without re-reading the input.",
  Segment: "Marks the boundaries of groups in sorted input, for window functions and ranking functions.",
  Sequence: "Runs each of its inputs in order and returns the rows of the last one; used for wide update plans.",
  "Sequence Project": "Computes ranking and window functions such as ROW_NUMBER over segmented input.",
  Sort:
    "Orders its input, for ORDER BY, merge joins, stream aggregates or window functions. Needs memory from the query's grant and spills to tempdb when the grant is too small; an index in the right order avoids it.",
  Split: "Splits each update into a delete and an insert, typically to maintain unique indexes.",
  "Stream Aggregate":
    "Computes GROUP BY aggregates over input that is already sorted by the grouping columns, one group at a time. Uses little memory.",
  "Table Delete": "Deletes rows from a heap.",
  "Table Insert": "Inserts rows into a heap.",
  "Table Scan":
    "Reads every row of a heap (a table with no clustered index). Its cost grows with the table, regardless of how many rows the query needs.",
  "Table Spool":
    "Stores rows in a temporary table in tempdb so they can be replayed, for example on the inner side of nested loops (rewinds) or for Halloween protection in updates.",
  "Table Update": "Updates rows in a heap.",
  "Table-valued function":
    "Calls a table-valued function. Multi-statement TVFs carry a fixed, usually wrong, row estimate (1 or 100 rows); inline TVFs are expanded into the plan instead.",
  Top: "Passes on only the first N rows and then stops its input early; this creates a row goal that changes the optimizer's estimates below it.",
  "Window Aggregate": "Computes windowed aggregates in batch mode, without a spool.",
  "Window Spool": "Stores window frames in a spool for row-mode window aggregates.",
};

/** Plain-language explanations of plan warnings, keyed by warning or rule name. */
export const WARNING_GLOSSARY: Record<string, string> = {
  ...Object.fromEntries(RULES.map((r) => [r.id, r.description])),
  NoJoinPredicate: "A join has no condition linking its inputs, producing every combination of rows.",
  PlanAffectingConvert:
    "A data type conversion in the query affects either the row estimate or the ability to seek an index.",
  SpillToTempDb: "An operator ran out of granted memory and wrote rows to tempdb.",
  SortSpillDetails: "Details of a sort spill: pages written to and read from tempdb, and the memory granted versus used.",
  HashSpillDetails: "Details of a hash spill: pages written to and read from tempdb.",
  ExchangeSpillDetails: "A parallelism exchange buffered rows in tempdb, usually because of order-preserving streams.",
  ColumnsWithNoStatistics: "The optimizer needed statistics on these columns and found none, so it guessed.",
  MemoryGrantWarning: "The memory reserved for the query was far larger than it used, or smaller than it needed.",
  UnmatchedIndexes: "A filtered index could not be used because the query is parameterized.",
  SpillOccurred: "Some operator spilled to tempdb.",
};

export function glossaryFor(term: string): string | undefined {
  return OPERATOR_GLOSSARY[term] ?? WARNING_GLOSSARY[term];
}
