import { Router } from 'express';
import { z } from 'zod';
import type { makeAuth } from '../auth';
import type { Db } from '../db';
import { compareStrategies, getStrategy, listStrategies, registerDefaultStrategies } from '../allocation';
import { loadAllocationRuleContext } from '../allocation/rules';
import { rankReplacements } from '../allocation/replacement';
import { runWhatIf } from '../allocation/what-if';
import { HttpError, idParam, parse } from '../http';
import { findRoster, loadDraft, loadLatest } from '../roster/store';

type Auth = ReturnType<typeof makeAuth>;

const compareBody = z.object({
  strategies: z.array(z.string().trim().min(1, 'Strategy names cannot be blank.')).min(1, 'Choose at least one strategy to compare.').optional(),
});

const whatIfBody = z.object({
  strategy: z.string().trim().min(1, 'Strategy names cannot be blank.').optional(),
  temporaryUnavailability: z.array(z.object({
    staffId: z.number().int().positive('Staff ID must be a positive whole number.'),
    startsAt: z.string().datetime({ offset: true, message: 'Enter a valid start timestamp with an offset.' }),
    endsAt: z.string().datetime({ offset: true, message: 'Enter a valid end timestamp with an offset.' }),
  })).superRefine((intervals, ctx) => {
    intervals.forEach((interval, index) => {
      if (Date.parse(interval.startsAt) >= Date.parse(interval.endsAt)) {
        ctx.addIssue({
          code: 'custom',
          path: [index, 'endsAt'],
          message: 'Temporary unavailability start must be before its end.',
        });
      }
    });
  }),
});

const replacementBody = z.object({
  sessionRoomId: z.number({ error: 'Choose a room and exam.' }).int('Choose a room and exam.').min(1, 'Choose a room and exam.'),
  leavingStaffId: z.number({ error: 'Choose the person being replaced.' }).int('Choose the person being replaced.').min(1, 'Choose the person being replaced.'),
});

export function allocationRoutes(db: Db, auth: Auth): Router {
  registerDefaultStrategies();
  const router = Router();
  const coordinatorOnly = [auth.requireAuth, auth.requireRole('coordinator')];

  router.post('/rosters/:id/allocation/compare', ...coordinatorOnly, async (req, res) => {
    const roster = await findRoster(db, idParam(req.params.id, 'roster'));
    if (roster.status !== 'draft') {
      throw new HttpError(409, 'Allocation comparison is only available for draft rosters.');
    }

    const body = parse(compareBody, req.body ?? {});
    const availableStrategies = listStrategies();
    const requestedNames = body.strategies ?? availableStrategies.map((strategy) => strategy.name);
    const knownNames = new Set(availableStrategies.map((strategy) => strategy.name));
    const unknownName = requestedNames.find((name) => !knownNames.has(name));
    if (unknownName) throw new HttpError(400, `Unknown allocation strategy "${unknownName}".`);

    const selectedStrategies = requestedNames.map((name) => getStrategy(name));
    const data = (await loadDraft(db, roster.id)).toData();
    const { staff, rules } = await loadAllocationRuleContext(db, data.seats);
    res.json(
      compareStrategies(
        { seats: data.seats, existingDuties: data.duties, staff, rules },
        selectedStrategies,
      ),
    );
  });

  router.post('/rosters/:id/allocation/what-if', ...coordinatorOnly, async (req, res) => {
    const roster = await findRoster(db, idParam(req.params.id, 'roster'));
    if (roster.status !== 'draft') {
      throw new HttpError(409, 'What-if simulation is only available for draft rosters.');
    }

    const body = parse(whatIfBody, req.body);
    const availableStrategies = listStrategies();
    const strategyName = body.strategy ?? availableStrategies[0]?.name;
    if (!strategyName) throw new HttpError(500, 'No allocation strategies are registered.');
    if (!availableStrategies.some((strategy) => strategy.name === strategyName)) {
      throw new HttpError(400, `Unknown allocation strategy "${strategyName}".`);
    }

    const draft = (await loadDraft(db, roster.id)).clone();
    const data = draft.toData();
    const { staff, rules } = await loadAllocationRuleContext(db, data.seats);
    const knownStaff = new Set(staff.map((person) => person.staffId));
    const unknownStaff = body.temporaryUnavailability.find((item) => !knownStaff.has(item.staffId));
    if (unknownStaff) throw new HttpError(400, `Unknown staff ID ${unknownStaff.staffId}.`);

    res.json(runWhatIf(
      { seats: data.seats, existingDuties: data.duties, staff, rules },
      getStrategy(strategyName),
      { temporaryUnavailability: body.temporaryUnavailability },
    ));
  });

  router.post('/rosters/:id/replacements/suggest', ...coordinatorOnly, async (req, res) => {
    const roster = await findRoster(db, idParam(req.params.id, 'roster'));
    const body = parse(replacementBody, req.body);
    const data = roster.status === 'draft'
      ? (await loadDraft(db, roster.id)).toData()
      : await loadLatest(db, roster.id);

    if (!data.seats.some((seat) => seat.sessionRoomId === body.sessionRoomId)) {
      throw new HttpError(400, 'That room and exam is not in this roster.');
    }
    if (!data.duties.some((duty) => duty.staffId === body.leavingStaffId && duty.sessionRoomId === body.sessionRoomId)) {
      throw new HttpError(400, 'That person is not assigned to this duty.');
    }

    const { staff, rules } = await loadAllocationRuleContext(db, data.seats);
    res.json(rankReplacements(
      { seats: data.seats, staff, existingDuties: data.duties, rules },
      { sessionRoomId: body.sessionRoomId, leavingStaffId: body.leavingStaffId },
    ));
  });

  return router;
}
