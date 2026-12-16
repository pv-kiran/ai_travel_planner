import { BasePlugin } from '@google/adk';
import type { BaseTool, Context, LlmRequest, LlmResponse } from '@google/adk';
import type { ClassifiedError } from '../schemas/classified-error.schema.js';
import { classifyException } from './research-error-classifier.js';

interface CapturedFailure {
  invocationId: string;
  toolName?: string;
  classification: ClassifiedError;
}

/** Per-Runner, notification-only capture of original ADK model/tool exceptions. */
export class ResearchErrorCapturePlugin extends BasePlugin {
  private readonly modelFailures: CapturedFailure[] = [];
  private readonly toolFailures: CapturedFailure[] = [];

  constructor() {
    super('structured_research_error_capture');
  }

  override async onModelErrorCallback(params: {
    callbackContext: Context;
    llmRequest: LlmRequest;
    error: Error;
  }): Promise<LlmResponse | undefined> {
    try {
      const invocationId = params.callbackContext.invocationId;
      if (typeof invocationId === 'string' && invocationId.length > 0) {
        this.modelFailures.push({ invocationId, classification: classifyException(params.error) });
      }
    } catch {
      // Capture is best-effort. Returning undefined preserves ADK's default error event.
    }
    return undefined;
  }

  override async onToolErrorCallback(params: {
    tool: BaseTool;
    toolArgs: Record<string, unknown>;
    toolContext: Context;
    error: Error;
  }): Promise<Record<string, unknown> | undefined> {
    try {
      const invocationId = params.toolContext.invocationId;
      if (typeof invocationId === 'string' && invocationId.length > 0) {
        this.toolFailures.push({
          invocationId,
          toolName: params.tool.name,
          classification: classifyException(params.error),
        });
      }
    } catch {
      // Capture is best-effort. Returning undefined preserves ADK's default tool response.
    }
    return undefined;
  }

  /** Return original model evidence only when this invocation had one such error. */
  getModelFailure(invocationId: string | undefined): ClassifiedError | undefined {
    if (!invocationId) return undefined;
    const failures = this.modelFailures.filter((failure) => failure.invocationId === invocationId);
    return failures.length === 1 ? failures[0]?.classification : undefined;
  }

  /** Return original tool evidence only when the tool/invocation pair is unambiguous. */
  getToolFailure(invocationId: string | undefined, toolName: string): ClassifiedError | undefined {
    if (!invocationId) return undefined;
    const failures = this.toolFailures.filter((failure) =>
      failure.invocationId === invocationId && failure.toolName === toolName);
    return failures.length === 1 ? failures[0]?.classification : undefined;
  }
}
