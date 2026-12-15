import { applyCorsHeaders } from '../auth/_security.js';
import syncMeetAttendanceHandler from './_syncMeetAttendance.js';
import dispatchHandler from './_dispatch.js';
import notifyHandler from './_notify.js';
import acknowledgeHandler from './_acknowledge.js';
import executiveSummaryHandler from './_executiveSummary.js';
import pushPublicKeyHandler from '../push/_publicKey.js';
import pushSubscribeHandler from '../push/_subscribe.js';
import pushUnsubscribeHandler from '../push/_unsubscribe.js';
import pushTestHandler from '../push/_test.js';

const ACTION_HANDLERS = {
  'sync-meet-attendance': syncMeetAttendanceHandler,
  dispatch: dispatchHandler,
  notify: notifyHandler,
  acknowledge: acknowledgeHandler,
  'executive-summary': executiveSummaryHandler,
  'push-public-key': pushPublicKeyHandler,
  'push-subscribe': pushSubscribeHandler,
  'push-unsubscribe': pushUnsubscribeHandler,
  'push-test': pushTestHandler,
};

export function resolveTrainingAction(req) {
  const queryAction = req?.query?.action;
  if (typeof queryAction === 'string' && queryAction.trim()) {
    return queryAction.trim().toLowerCase();
  }
  if (Array.isArray(queryAction) && typeof queryAction[0] === 'string' && queryAction[0].trim()) {
    return queryAction[0].trim().toLowerCase();
  }

  const rawUrl = typeof req?.url === 'string' ? req.url : '';
  if (rawUrl) {
    try {
      const parsed = new URL(rawUrl, 'http://localhost');
      const paramAction = parsed.searchParams.get('action');
      if (paramAction && paramAction.trim()) {
        return paramAction.trim().toLowerCase();
      }
      const prefix = '/api/training/';
      const idx = parsed.pathname.indexOf(prefix);
      if (idx >= 0) {
        const segment = parsed.pathname
          .slice(idx + prefix.length)
          .split('/')[0]
          ?.trim()
          .toLowerCase();
        if (segment && segment !== 'router') {
          return segment;
        }
      }
      const pushPrefix = '/api/push/';
      const pushIdx = parsed.pathname.indexOf(pushPrefix);
      if (pushIdx >= 0) {
        const segment = parsed.pathname
          .slice(pushIdx + pushPrefix.length)
          .split('/')[0]
          ?.trim()
          .toLowerCase();
        if (segment) {
          return `push-${segment}`;
        }
      }
    } catch {}
  }

  return '';
}

export default async function handler(req, res) {
  const action = resolveTrainingAction(req);
  if (action && Object.prototype.hasOwnProperty.call(ACTION_HANDLERS, action)) {
    const targetHandler = ACTION_HANDLERS[action];
    return targetHandler(req, res);
  }

  applyCorsHeaders(req, res, 'POST,OPTIONS');
  if (req?.method === 'OPTIONS') {
    return res.status(200).end();
  }

  return res.status(404).json({
    ok: false,
    error: 'Endpoint de treinamento não encontrado.',
  });
}
