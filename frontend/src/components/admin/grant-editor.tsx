"use client";

import { useId } from "react";
import type { ChoiceScope, ScopeGrant } from "../../lib/admin-client";
import { choicesFor, DATASET_LABEL, datasetsIn, emptyGrant, MODE_LABEL, type Dataset } from "./grant-rules";

export type GrantEditorProps = {
  /** The only choices allowed. They come from the server (or a role, for an employee). */
  options: readonly ChoiceScope[];
  value: readonly ScopeGrant[];
  onChange: (grants: ScopeGrant[]) => void;
  legend: string;
};

const fieldset = "rounded-lg border border-slate-300 p-3";
const chip = "flex min-h-[44px] items-center gap-2 rounded-md px-2 text-sm text-slate-900";
const small = "min-h-[44px] rounded-lg border border-[var(--gsr-border)] px-3 text-sm font-medium text-[var(--gsr-text)] hover:bg-[var(--gsr-selected)] hover:text-[var(--gsr-selected-text)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--gsr-accent)] disabled:cursor-not-allowed disabled:text-[var(--gsr-muted)]";

function CheckGroup({ label, values, selected, onToggle }: { label: string; values: string[]; selected: readonly string[]; onToggle: (value: string) => void }) {
  return (
    <fieldset className={fieldset}>
      <legend className="px-1 text-sm font-semibold">{label}</legend>
      {values.length === 0 ? <p className="text-sm text-slate-600">None available.</p> : (
        <div className="flex flex-wrap gap-x-4">
          {values.map((value) => (
            <label key={value} className={chip}>
              <input type="checkbox" className="h-4 w-4" checked={selected.includes(value)} onChange={() => onToggle(value)} />
              {value}
            </label>
          ))}
        </div>
      )}
    </fieldset>
  );
}

/**
 * Typed grant editor. Every choice is a checkbox or option from the server list:
 * no free text, no wildcard and no "all" shortcut. Blank means nothing is granted.
 */
export function GrantEditor({ options, value, onChange, legend }: GrantEditorProps) {
  const id = useId();
  const datasets = datasetsIn(options);

  const update = (index: number, next: ScopeGrant) => onChange(value.map((grant, at) => (at === index ? next : grant)));
  const toggle = (list: readonly string[], item: string) => (list.includes(item) ? list.filter((entry) => entry !== item) : [...list, item]);

  return (
    <fieldset className="flex flex-col gap-3">
      <legend className="text-base font-semibold text-slate-900">{legend}</legend>
      {datasets.length === 0 ? <p className="text-sm text-slate-700">You have no data sources you can grant.</p> : null}
      {value.length === 0 ? <p className="text-sm text-slate-700">No data access. Add a grant to give access.</p> : null}
      {value.map((grant, index) => {
        const choices = choicesFor(options, grant.dataset);
        return (
          <section key={index} aria-label={`Grant ${index + 1}`} className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <label className="flex flex-col gap-1 text-sm font-medium" htmlFor={`${id}-dataset-${index}`}>
                Data source
                <select
                  id={`${id}-dataset-${index}`}
                  className="min-h-[44px] rounded-lg border border-slate-300 bg-white px-3"
                  value={grant.dataset}
                  onChange={(event) => {
                    const dataset = event.target.value as Dataset;
                    update(index, emptyGrant(dataset, choicesFor(options, dataset)));
                  }}
                >
                  {datasets.map((dataset) => <option key={dataset} value={dataset}>{DATASET_LABEL[dataset]}</option>)}
                </select>
              </label>
              <button type="button" className={small} onClick={() => onChange(value.filter((_, at) => at !== index))}>Remove grant {index + 1}</button>
            </div>
            <CheckGroup label="Sites" values={choices.sites} selected={grant.sites} onToggle={(site) => update(index, { ...grant, sites: toggle(grant.sites, site) })} />
            <fieldset className={fieldset}>
              <legend className="px-1 text-sm font-semibold">Records</legend>
              {choices.modes.map((mode) => (
                <label key={mode} className={chip}>
                  <input type="radio" className="h-4 w-4" name={`${id}-mode-${index}`} checked={grant.record_mode === mode}
                    onChange={() => update(index, { ...grant, record_mode: mode, selected_records: [] })} />
                  {MODE_LABEL[mode]}
                </label>
              ))}
            </fieldset>
            <CheckGroup label="Fields" values={choices.fields} selected={grant.fields} onToggle={(field) => update(index, { ...grant, fields: toggle(grant.fields, field) })} />
            <CheckGroup label="Metrics" values={choices.metrics} selected={grant.metrics} onToggle={(metric) => update(index, { ...grant, metrics: toggle(grant.metrics, metric) })} />
            <CheckGroup label="Tools" values={choices.tools} selected={grant.tools} onToggle={(tool) => update(index, { ...grant, tools: toggle(grant.tools, tool) })} />
          </section>
        );
      })}
      {datasets.length > 0 ? (
        <button type="button" className={`${small} self-start`} onClick={() => onChange([...value, emptyGrant(datasets[0], choicesFor(options, datasets[0]))])}>
          Add grant
        </button>
      ) : null}
    </fieldset>
  );
}
