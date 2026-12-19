import { useRef, useState } from "react";
import { SAMPLES } from "../samples";

interface Props {
  onFile(file: File): void;
  onText(text: string, name: string): void;
  error?: { message: string; hint?: string } | null;
}

export function InputScreen({ onFile, onText, error }: Props) {
  const [text, setText] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);

  return (
    <div className="input-screen">
      <section className="hero">
        <h1>Find out why a SQL Server query is slow</h1>
        <p className="lede">
          Open an execution plan and get its problems ranked by likely impact, each tied to an operator, with the XML evidence and a
          concrete fix. Plans are parsed in this browser and never uploaded.
        </p>
      </section>

      {error && (
        <div className="error-box" role="alert">
          <strong>{error.message}</strong>
          {error.hint && <p>{error.hint}</p>}
        </div>
      )}

      <div className="input-grid">
        <div
          className="dropzone"
          onClick={() => fileRef.current?.click()}
          onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && fileRef.current?.click()}
          role="button"
          tabIndex={0}
        >
          <svg viewBox="0 0 24 24" width="36" height="36" aria-hidden="true">
            <path d="M12 3v12m0-12 4.5 4.5M12 3 7.5 7.5M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          <strong>Drop a .sqlplan or .xml file</strong>
          <span>or click to choose one</span>
          <input
            ref={fileRef}
            type="file"
            accept=".sqlplan,.xml,.txt,application/xml,text/xml"
            hidden
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) onFile(f);
              e.target.value = "";
            }}
          />
        </div>

        <div className="paste">
          <label htmlFor="paste-xml">Or paste ShowPlanXML</label>
          <textarea
            id="paste-xml"
            spellCheck={false}
            placeholder={'<ShowPlanXML xmlns="http://schemas.microsoft.com/sqlserver/2004/07/showplan" ...'}
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
          <button className="btn primary" disabled={!text.trim()} onClick={() => onText(text, "pasted-plan")}>
            Analyze
          </button>
        </div>
      </div>

      <section className="samples">
        <h2>Try a sample plan</h2>
        <p className="muted">Synthetic plans from the rules engine's test corpus, one per problem family.</p>
        <div className="sample-grid">
          {SAMPLES.map((s) => (
            <button key={s.file} className="sample" onClick={async () => onText(await s.load(), s.file)}>
              <span className="sample-title">
                {s.title}
                <span className={`chip ${s.actual ? "actual" : "estimated"}`}>{s.actual ? "actual" : "estimated"}</span>
              </span>
              <span className="sample-note">{s.note}</span>
            </button>
          ))}
        </div>
      </section>

      <section className="howto">
        <h2>Getting a plan</h2>
        <ul>
          <li>
            <strong>Actual plan (best):</strong> in SSMS turn on <em>Include Actual Execution Plan</em> (Ctrl+M), run the query, then right-click
            the plan and choose <em>Save Execution Plan As</em>. Or run it after <code>SET STATISTICS XML ON;</code>.
          </li>
          <li>
            <strong>Last actual plan of a cached query:</strong> enable <code>ALTER DATABASE SCOPED CONFIGURATION SET LAST_QUERY_PLAN_STATS = ON;</code>{" "}
            and read <code>sys.dm_exec_query_plan_stats(plan_handle)</code>.
          </li>
          <li>
            <strong>Query Store:</strong> <code>sys.query_store_plan.query_plan</code> holds estimated plans; rules that need runtime counters are
            skipped and say so.
          </li>
        </ul>
      </section>
    </div>
  );
}
