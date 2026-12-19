export interface SemanticConnection { url: string; token: string; gateway: boolean }
export interface SemanticOption {
  bundle_id: string; manifest_hash: string; model: string; policy?: string;
  scope?: 'bundle';
  binding_id?: string;
}
export interface SemanticRequest {
  action: 'list' | 'import' | 'inspect' | 'select' | 'forget' | 'task' | 'result' | 'export' | 'discover' | 'configure';
  connection?: SemanticConnection;
  option?: SemanticOption;
  name?: string;
  session?: string;
  agent: string;
  dataset?: string;
  task?: string;
  resultId?: string;
}
export interface SemanticView {
  options?: SemanticOption[];
  error?: string;
  saved?: boolean;
  selected?: string;
  executionConfigured?: boolean;
  locked?: string;
  /** Why the last turn could not bind business data, when it went ahead without it. */
  issue?: string;
  datasets?: { id: string; name: string; model: string; version: string; gateway: boolean }[];
  tasks?: { id: string; name: string; dataset?: string }[];
  catalog?: {
    sources?: { source: string; measures: { id: string; label?: string }[] }[];
    catalog: string; model?: string; grain?: string[]; definition?: string; template?: string;
    executionConfigured: boolean;
    measures: {
      id: string; label?: string; description?: string; operation: string; population?: string;
      required_dimensions?: string[];
    }[];
    dimensions?: { id: string; label: string; description?: string; parents?: string[] }[];
    capabilities?: { id: string; measures: string[]; operations: string[] }[];
  };
  snapshot?: {
    id: string; dataset: string; version: string; time: string; columns: string[];
    rows: (string | number | null)[][]; details: string[]; truncated: boolean;
  } | null;
}
export type SemanticInvoke = (request: SemanticRequest) => Promise<SemanticView>;
