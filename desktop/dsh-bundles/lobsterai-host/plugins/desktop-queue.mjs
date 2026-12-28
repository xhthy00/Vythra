export function createDesktopQueueActions(ctx, state) {
  const resumed = new Map();

  function boundAgent({ sessionId, coworkSessionId } = {}) {
    const binding = state.sessionContexts.get(sessionId);
    if (!coworkSessionId || binding?.coworkSessionId !== coworkSessionId || binding.sideChat) return undefined;
    const agent = ctx.get('agents')?.get(sessionId);
    return agent?.session.header.origin === 'subagent' ? undefined : agent;
  }

  function queueState(agent) {
    if (!agent || agent.status !== 'idle') return null;
    const count = agent.inbox.nextTurn.filter(message => message.source.kind === 'user').length;
    return count ? { cursor: agent.session.seq - 1, count } : null;
  }

  return {
    inspect(payload) {
      return queueState(boundAgent(payload));
    },

    async resume(payload) {
      const agent = boundAgent(payload);
      const snapshot = queueState(agent);
      if (!snapshot || snapshot.cursor !== payload.cursor || resumed.has(agent)) return false;
      const controller = ctx.get('sessionController');
      if (!controller) return false;
      const activity = { stopping: false };
      resumed.set(agent, activity);
      try {
        await controller.resumeQueue({ sessionId: payload.sessionId });
        const release = () => {
          if (resumed.get(agent) === activity) resumed.delete(agent);
        };
        void agent.whenIdle().then(release, release);
        return true;
      } catch (error) {
        resumed.delete(agent);
        throw error;
      }
    },

    async stop(payload) {
      const agent = boundAgent(payload);
      const activity = resumed.get(agent);
      if (!activity || agent.status !== 'running') return false;
      if (!activity.stopping) {
        activity.stopping = true;
        try {
          await ctx.get('sessionController').cancel({ sessionId: payload.sessionId });
        } catch (error) {
          activity.stopping = false;
          throw error;
        }
      }
      return true;
    },
  };
}
