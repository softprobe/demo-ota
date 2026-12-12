import type { BaseMessage, BaseMessageLike } from '@langchain/core/messages';
import { SystemMessage } from '@langchain/core/messages';
import { tool } from '@langchain/core/tools';
import { ChatAnthropic } from '@langchain/anthropic';
import { ChatGoogleGenerativeAI } from '@langchain/google-genai';
import { END, MessagesAnnotation, START, StateGraph } from '@langchain/langgraph';
import { ToolNode } from '@langchain/langgraph/prebuilt';
import { ChatOpenAI } from '@langchain/openai';
import type { ZodType } from 'zod';
import { startTravelAgent } from '../vercel-ai/server.mjs';

type TravelTool = {
  description: string;
  inputSchema: ZodType;
  execute(args: unknown, options: { abortSignal?: AbortSignal }): Promise<unknown>;
};

type TravelTurn = {
  session: { id: string; provider: string; model: string };
  messages: BaseMessageLike[];
  system: string;
  tools: Record<string, TravelTool>;
  allowedTools: string[];
  prepared(): boolean;
  signal: AbortSignal;
};

function buildModel(provider: string, model: string) {
  if (provider === 'google') {
    const apiKey = process.env.GOOGLE_GENERATIVE_AI_API_KEY || process.env.GEMINI_API_KEY || process.env.GEMINI_KEY;
    return new ChatGoogleGenerativeAI({ model, apiKey, maxOutputTokens: 1024 });
  }
  if (provider === 'anthropic') {
    const authToken = process.env.ANTHROPIC_AUTH_TOKEN;
    return new ChatAnthropic({
      model, maxTokens: 1024, apiKey: process.env.ANTHROPIC_API_KEY,
      clientOptions: authToken ? { authToken } : undefined,
    });
  }
  if (provider === 'openai') {
    return new ChatOpenAI({ model, maxTokens: 1024, apiKey: process.env.OPENAI_API_KEY });
  }
  return new ChatOpenAI({
    model, maxTokens: 1024, apiKey: process.env.AI_COMPATIBLE_API_KEY || 'local',
    useResponsesApi: false, configuration: { baseURL: process.env.AI_COMPATIBLE_BASE_URL?.trim() },
  });
}

async function runLangGraphTurn({ session, messages, system, tools, allowedTools, prepared, signal }: TravelTurn) {
  const travelTools = allowedTools.map(name => {
    const definition = tools[name];
    return tool((args, config) => definition.execute(args, { abortSignal: config?.signal ?? signal }), {
      name, description: definition.description, schema: definition.inputSchema,
    });
  });

  const model = buildModel(session.provider, session.model).bindTools(travelTools);
  let rounds = 0;
  const graph = new StateGraph(MessagesAnnotation)
    .addNode('model', async (state, config) => {
      rounds += 1;
      return { messages: [await model.invoke([new SystemMessage(system), ...state.messages], config)] };
    })
    .addNode('tools', new ToolNode(travelTools))
    .addEdge(START, 'model')
    .addConditionalEdges('model', ({ messages }) => {
      const last = messages.at(-1);
      return last && 'tool_calls' in last && Array.isArray(last.tool_calls) && last.tool_calls.length > 0 ? 'tools' : END;
    }, ['tools', END])
    .addConditionalEdges('tools', () => prepared() || rounds >= 10 ? END : 'model', ['model', END])
    .compile();

  const result = await graph.invoke({ messages }, {
    configurable: { thread_id: session.id },
    metadata: { session_id: session.id },
    signal,
  });
  const newMessages: BaseMessage[] = result.messages.slice(messages.length);
  const last = newMessages.at(-1);
  return {
    text: last?.getType() === 'ai' ? last.text : '',
    response: { messages: newMessages },
  };
}

startTravelAgent('langgraph-js', runLangGraphTurn);
