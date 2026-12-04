import { applyCorsHeaders } from '../auth/_security.js';
import syncMeetAttendanceHandler from './_syncMeetAttendance.js';
import dispatchHandler from './_dispatch.js';
import notifyHandler from './_notify.js';
import acknowledgeHandler from './_acknowledge.js';
import executiveSummaryHandler from './_executiveSummary.js';
import dailyRoomHandler from './_dailyRoom.js';
import dailyTokenHandler from './_dailyToken.js';
import meetRoomHandler from './_meetRoom.js';

const ACTION_HANDLERS = {
  'sync-meet-attendance': syncMeetAttendanceHandler,
  dispatch: dispatchHandler,
  notify: notifyHandler,
  acknowledge: acknowledgeHandler,
  'executive-summary': executiveSummaryHandler,
  'daily-room': dailyRoomHandler,
  'daily-token': dailyTokenHandler,
  'meet-room': meetRoomHandler,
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
