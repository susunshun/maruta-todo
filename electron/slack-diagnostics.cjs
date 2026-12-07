'use strict';

const safeCodes = new Set([
  'ENOENT','EACCES','EPERM','ERR_CHILD_PROCESS_STDIO_MAXBUFFER',
  'CODEX_TIMEOUT','CODEX_RESPONSE_TOO_LARGE','CODEX_EXIT','CODEX_MCP_FORMAT',
  'CODEX_TURN_FAILED','CODEX_INVALID_JSON','CODEX_INTERRUPTED','CODEX_TURN_TIMEOUT',
  'MCP_TOOL_ERROR'
]);
const safeValues = new Set([
  'login-shell','fallback','process','explicit','ok','unavailable','invalid',
  'completed','failed','interrupted','unknown',
  'network','permission','command-not-found','authentication'
]);

const skillMetadata={
  purpose:['skill-fetch'],approvalPolicy:['on-request'],sandbox:['read-only'],
  code:[...safeCodes,'runtime_access_denied'],operation:['orca.tab.list']
};

function errorFields(error) {
  const code = error?.code;
  const fields = {};
  if (Number.isInteger(code) || safeCodes.has(code)) fields.code = code;
  if (/Missing environ?ment variable:|Codexの設定で必要な環境変数/i.test(error?.message ?? '')) fields.missingEnvironmentVariable = true;
  if (error?.killed === true) fields.killed = true;
  if (typeof error?.stdout === 'string') fields.stdoutBytes = Buffer.byteLength(error.stdout);
  if (typeof error?.stderr === 'string') fields.stderrBytes = Buffer.byteLength(error.stderr);
  return fields;
}

function permissionCode(output) {
  if(typeof output!=='string')return undefined;
  try {
    const data=JSON.parse(output);
    for(const code of [data?.error?.code,data?.code])
      if(['runtime_access_denied','EPERM','EACCES'].includes(code))return code;
  } catch {}
  if(/\bruntime_access_denied\b/.test(output))return 'runtime_access_denied';
  if(/\bEPERM\b|operation not permitted/i.test(output))return 'EPERM';
  if(/\bEACCES\b|permission denied/i.test(output))return 'EACCES';
}

function commandFailureKind(output) {
  if (typeof output !== 'string') return 'unknown';
  if(permissionCode(output))return 'permission';
  if (/command not found|not found in PATH/i.test(output)) return 'command-not-found';
  if (/could not resolve host|ENOTFOUND|ECONNREFUSED|network is unreachable|failed to connect/i.test(output)) return 'network';
  if (/permission denied|operation not permitted|read-only file system|sandbox denied/i.test(output)) return 'permission';
  if (/invalid_auth|not_authed|token_expired|authentication required|unauthorized/i.test(output)) return 'authentication';
  return 'unknown';
}

class OperationDiagnostics {
  constructor(version) {
    this.header = `Maruta TODO ${version} | ${process.platform}/${process.arch}`;
    this.lines = [];
    this.nextId = 0;
  }

  async run(operation, work) {
    const id = ++this.nextId;
    const start = Date.now();
    const trace = (step, fields = {}) => {
      const metadata = Object.entries(fields).filter(([key, value]) =>
        typeof value === 'boolean' || Number.isFinite(value) || safeValues.has(value) || skillMetadata[key]?.includes(value)
      );
      this.lines.push(`${new Date().toISOString()} [${id}] ${operation} ${step}${metadata.length ? ' ' + JSON.stringify(Object.fromEntries(metadata)) : ''}`);
      if (this.lines.length > 250) this.lines.shift();
    };
    trace('start');
    try {
      const result = await work(trace);
      trace('success', {
        elapsedMs: Date.now() - start, items: result?.items?.length,
        skipped: result?.skipped, duplicates: result?.duplicates, sourceCount: result?.sourceCount, servers: result?.servers?.length, added: result?.added
      });
      return result;
    } catch (error) {
      trace('failure', { elapsedMs: Date.now() - start, ...errorFields(error) });
      throw error;
    }
  }

  read() {
    return [this.header, ...this.lines].join('\n');
  }
}

module.exports = { OperationDiagnostics, SlackDiagnostics:OperationDiagnostics, errorFields, commandFailureKind, permissionCode };
