import type { ChoiceScope, ScopeGrant } from "../../lib/admin-client";

export type Dataset = ScopeGrant["dataset"];
export type RecordMode = ScopeGrant["record_mode"];

export const DATASET_LABEL: Record<Dataset, string> = { "byd-leads-new": "BYD leads", "byd-panel": "BYD panel" };
export const MODE_LABEL: Record<RecordMode, string> = {
  assigned: "Records assigned to the person (needs a staff mapping)",
  selected: "Selected records only",
  all_permitted: "All records on the chosen sites",
};

export type Choices = { sites: string[]; fields: string[]; metrics: string[]; tools: string[]; modes: RecordMode[] };

const unique = (values: string[]) => [...new Set(values)].sort();

/** Everything the server offered for one dataset. Nothing outside this list can be picked. */
export function choicesFor(options: readonly ChoiceScope[], dataset: Dataset): Choices {
  const scopes = options.filter((scope) => scope.dataset === dataset);
  return {
    sites: unique(scopes.flatMap((scope) => scope.sites)),
    fields: unique(scopes.flatMap((scope) => scope.fields)),
    metrics: unique(scopes.flatMap((scope) => scope.metrics)),
    tools: unique(scopes.flatMap((scope) => scope.tools)),
    modes: [...new Set(scopes.map((scope) => scope.record_mode))],
  };
}

export function datasetsIn(options: readonly ChoiceScope[]): Dataset[] {
  return [...new Set(options.map((scope) => scope.dataset))];
}

/** A new grant starts empty. An empty selection grants nothing, never "all". */
export function emptyGrant(dataset: Dataset, choices: Choices): ScopeGrant {
  return { dataset, sites: [], record_mode: choices.modes[0] ?? "assigned", selected_records: [], fields: [], metrics: [], tools: [] };
}

/**
 * The choices for an individual employee: the server options cut down to the
 * chosen role's own grants. An individual scope can only narrow the role.
 */
export function narrowToRole(options: readonly ChoiceScope[], roleGrants: readonly ScopeGrant[]): ChoiceScope[] {
  const result: ChoiceScope[] = [];
  for (const grant of roleGrants) {
    const offered = choicesFor(options, grant.dataset);
    const keep = (values: readonly string[], allowed: string[]) => values.filter((value) => allowed.includes(value));
    if (!offered.modes.includes(grant.record_mode)) continue;
    result.push({
      dataset: grant.dataset,
      record_mode: grant.record_mode,
      sites: keep(grant.sites, offered.sites),
      fields: keep(grant.fields, offered.fields),
      metrics: keep(grant.metrics, offered.metrics),
      tools: keep(grant.tools, offered.tools),
    });
  }
  return result;
}

/** Problems that block saving. The server checks again; this only stops clear mistakes early. */
export function grantProblems(grants: readonly ScopeGrant[], options: readonly ChoiceScope[]): string[] {
  const problems: string[] = [];
  grants.forEach((grant, index) => {
    const label = `Grant ${index + 1}`;
    const choices = choicesFor(options, grant.dataset);
    if (!datasetsIn(options).includes(grant.dataset)) problems.push(`${label}: this data source is not available to you.`);
    if (grant.sites.length === 0) problems.push(`${label}: choose at least one site.`);
    if (grant.fields.length === 0) problems.push(`${label}: choose at least one field.`);
    if (!choices.modes.includes(grant.record_mode)) problems.push(`${label}: this record type is not available to you.`);
    if (grant.record_mode === "selected" && grant.selected_records.length === 0) {
      problems.push(`${label}: selected-record grants need record choices, which this screen cannot offer yet. Use another record type.`);
    }
    const outside = [
      ...grant.sites.filter((value) => !choices.sites.includes(value)),
      ...grant.fields.filter((value) => !choices.fields.includes(value)),
      ...grant.metrics.filter((value) => !choices.metrics.includes(value)),
      ...grant.tools.filter((value) => !choices.tools.includes(value)),
    ];
    if (outside.length) problems.push(`${label}: some choices are outside your authority and must be removed.`);
  });
  return problems;
}

/** Plain-text summary of one grant for previews. */
export function describeGrant(grant: ScopeGrant): string {
  const list = (values: readonly string[]) => (values.length ? values.join(", ") : "none");
  return `${DATASET_LABEL[grant.dataset]}: sites ${list(grant.sites)}; ${MODE_LABEL[grant.record_mode].toLowerCase()}; fields ${list(grant.fields)}; metrics ${list(grant.metrics)}; tools ${list(grant.tools)}.`;
}
