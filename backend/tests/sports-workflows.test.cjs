const test = require('node:test');
const assert = require('node:assert/strict');

const prisma = {};
global.prisma = prisma;
const { registerForSport, registerChampionshipAthlete, listSportsStandings, cancelSportsRegistration } = require('../src/controllers/sports.controller.ts');
const { generateTeamJoinCode, acceptTeamInvitation, sendTeamInvitation } = require('../src/controllers/sports-team.controller.ts');
const { api } = require('../../frontend/src/lib/api.ts');
const { Prisma } = require('@prisma/client');
const { createPaymentRecord, approvePayment, rejectPayment } = require('../src/controllers/sports-payment.controller.ts');
const analytics = require('../src/controllers/sports-analytics.controller.ts').default;
const notifications = require('../src/controllers/sports-notification.controller.ts').default;
const { createFixtureNotifications } = require('../src/services/sportsFixtureNotifications.service.ts');
const { createFixture } = require('../src/controllers/sports-fixture.controller.ts');

function response() {
  return {
    statusCode: 200,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };
}

const user = { userId: 'student', tenantId: 'tenant', role: 'STUDENT' };

test('notification inbox and read operations are scoped to the signed-in user and tenant', async () => {
  let where;
  prisma.notification = {
    findMany: async (query) => { where = query.where; return [{ id: 'notice' }]; },
    count: async () => 1,
    updateMany: async (query) => { where = query.where; return { count: 0 }; },
  };
  const inbox = response();
  await notifications.getUserNotifications({ user, query: {} }, inbox, assert.fail);
  assert.deepEqual(where, { recipientId: 'student', tenantId: 'tenant' });
  assert.equal(inbox.body.data.length, 1);
  const changed = response();
  await notifications.markAsRead({ user, params: { notificationId: 'other-users-notice' } }, changed, assert.fail);
  assert.equal(changed.statusCode, 404);
  assert.equal(where.recipientId, 'student');
  assert.equal(where.tenantId, 'tenant');
  const forbidden = response();
  await notifications.sendNotification({ user, body: {} }, forbidden, assert.fail);
  assert.equal(forbidden.statusCode, 403);
});

test('fixture notifications deduplicate active tenant members from linked teams', async () => {
  let records;
  const count = await createFixtureNotifications({
    sportsTeamMember: { findMany: async ({ where }) => {
      assert.equal(where.tenantId, 'tenant');
      assert.equal(where.user.tenantId, 'tenant');
      assert.deepEqual(where.teamId.in, ['home', 'away']);
      return [{ userId: 'a' }, { userId: 'a' }, { userId: 'b' }];
    } },
    notification: { createMany: async ({ data }) => { records = data; return { count: data.length }; } },
  }, 'tenant', {
    id: 'fixture', homeTeamId: 'home', awayTeamId: 'away',
    homeTeam: 'Home', awayTeam: 'Away', date: new Date('2026-12-05'), venue: 'Ground',
  }, false);
  assert.equal(count, 2);
  assert.deepEqual(records.map((record) => record.recipientId), ['a', 'b']);
  assert.ok(records.every((record) => record.type === 'FIXTURE_SCHEDULE'));
});

test('fixture team links reject teams outside the tenant and sport', async () => {
  prisma.sportsTeam = { findMany: async ({ where }) => {
    assert.equal(where.tenantId, 'tenant');
    assert.equal(where.sportName.equals, 'Football');
    return [];
  } };
  const res = response();
  await createFixture({ user: { ...user, role: 'ADMIN' }, body: {
    sportName: 'Football', homeTeam: 'Home', awayTeam: 'Away', competitionName: 'League',
    date: '2026-12-05', venue: 'Ground', homeTeamId: 'outside-tenant',
  } }, res);
  assert.equal(res.statusCode, 400);
});

test('fixture creation saves selected team IDs and notifies their active members', async () => {
  let createdData;
  let notices;
  prisma.sportsTeam = { findMany: async () => [{ id: 'home', name: 'Official home' }] };
  prisma.$transaction = (callback) => callback({
    sportsFixture: { create: async ({ data }) => {
      createdData = data;
      return { id: 'fixture', ...data, tournament: null };
    } },
    sportsTeamMember: { findMany: async () => [{ userId: 'student' }] },
    notification: { createMany: async ({ data }) => { notices = data; return { count: data.length }; } },
  });
  const res = response();
  await createFixture({ user: { ...user, role: 'ADMIN' }, body: {
    sportName: 'Football', homeTeam: 'Old name', awayTeam: 'Away', competitionName: 'League',
    date: '2026-12-05', venue: 'Ground', homeTeamId: 'home',
  } }, res);
  assert.equal(res.statusCode, 201);
  assert.equal(createdData.homeTeamId, 'home');
  assert.equal(createdData.homeTeam, 'Official home');
  assert.equal(notices[0].recipientId, 'student');
  assert.equal(res.body.notificationCount, 1);
});

test('single-event registration rejects events outside the registration window', async () => {
  for (const [open, close] of [
    [new Date(Date.now() + 60_000), null],
    [null, new Date(Date.now() - 60_000)],
  ]) {
    prisma.$transaction = (callback) => callback({
      $queryRaw: async () => [{ id: 'event' }],
      sportsEvent: { findFirst: async () => ({
        status: 'UPCOMING', registrationOpenDate: open, registrationCloseDate: close,
      }) },
    });
    const res = response();
    await registerForSport({ user, body: { eventId: 'event' } }, res);
    assert.equal(res.statusCode, 409);
    assert.equal(res.body.success, false);
  }
});

test('a successful registration creates its notification within the transaction', async () => {
  let notice;
  prisma.$transaction = (callback) => callback({
    $queryRaw: async () => [{ id: 'event' }],
    sportsEvent: { findFirst: async () => ({
      id: 'event', title: 'Football', status: 'UPCOMING', fee: 0, maxParticipants: null,
      registrationOpenDate: null, registrationCloseDate: null,
    }) },
    sportsRegistration: {
      count: async () => 0,
      findFirst: async () => null,
      create: async () => ({ id: 'reg' }),
    },
    notification: { create: async ({ data }) => { notice = data; return data; } },
  });
  const res = response();
  await registerForSport({ user, body: { eventId: 'event' } }, res);
  assert.equal(res.statusCode, 201);
  assert.equal(notice.tenantId, 'tenant');
  assert.equal(notice.recipientId, 'student');
  assert.equal(notice.relatedEntityId, 'reg');
});

test('championship registration rejects a closed registration window', async () => {
  prisma.$transaction = (callback) => callback({
    $queryRaw: async () => [],
    sportsEvent: { findMany: async () => [{
      id: 'event', status: 'UPCOMING', registrationOpenDate: null,
      registrationCloseDate: new Date(Date.now() - 60_000),
    }] },
  });
  const res = response();
  await registerChampionshipAthlete({
    user, body: { eventIds: ['event'], athleteDetails: {} },
  }, res);
  assert.equal(res.statusCode, 409);
  assert.equal(res.body.success, false);
});

test('standings separate tournaments and use tournament points', async () => {
  const base = {
    sportName: 'Football', competitionName: 'League', roundName: null,
    homeTeam: 'A', awayTeam: 'B', homeScore: '2', awayScore: '1',
  };
  prisma.sportsFixture = { findMany: async () => [
    { ...base, tournamentId: 'one', tournament: {
      tenantId: 'tenant', name: 'First', winPoints: 2, drawPoints: 1, lossPoints: 0,
    } },
    { ...base, tournamentId: 'two', tournament: {
      tenantId: 'tenant', name: 'Second', winPoints: 5, drawPoints: 2, lossPoints: 1,
    } },
  ] };
  const res = response();
  await listSportsStandings({ user }, res);
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.data.length, 4);
  assert.deepEqual(res.body.data.filter((row) => row.teamName === 'A').map((row) => row.points), [2, 5]);
  assert.deepEqual(res.body.data.filter((row) => row.teamName === 'B').map((row) => row.points), [0, 1]);
});

test('a team invitation code is persisted for its recipient and can be accepted', async () => {
  let invitation;
  prisma.sportsTeam = { findFirst: async () => ({ id: 'team' }) };
  prisma.user = { findFirst: async () => ({ id: 'student' }) };
  prisma.sportsTeamMember = { findFirst: async () => null };
  prisma.sportsTeamInvitation = {
    findFirst: async () => invitation ?? null,
    create: async ({ data }) => (invitation = { id: 'invite', ...data }),
  };
  const generated = response();
  await generateTeamJoinCode({
    user: { ...user, role: 'ADMIN' },
    params: { teamId: 'team' },
    body: { userId: 'student' },
  }, generated);
  assert.equal(generated.statusCode, 201);
  assert.equal(invitation.teamId, 'team');
  assert.equal(invitation.userId, 'student');

  prisma.$transaction = (callback) => callback({
    sportsTeamInvitation: { updateMany: async ({ where }) => {
      assert.equal(where.userId, 'student');
      return { count: 1 };
    } },
    sportsTeamMember: { upsert: async ({ create }) => create },
  });

  const accepted = response();
  await acceptTeamInvitation({
    user, body: { invitationCode: invitation.code },
  }, accepted);
  assert.equal(accepted.statusCode, 200);
  assert.equal(accepted.body.data.teamId, 'team');
  assert.equal(accepted.body.data.userId, 'student');
});

test('team invitations by email are scoped to students in the manager tenant', async () => {
  prisma.sportsTeam = { findFirst: async ({ where }) => {
    assert.equal(where.tenantId, 'tenant');
    return { id: 'team' };
  } };
  prisma.user = { findFirst: async ({ where }) => {
    assert.deepEqual(where, { tenantId: 'tenant', role: 'STUDENT', email: 'student@example.test' });
    return { id: 'student' };
  } };
  prisma.sportsTeamMember = { findFirst: async () => null };
  prisma.sportsTeamInvitation = {
    findFirst: async () => null,
    create: async ({ data }) => ({ id: 'invite', ...data }),
  };
  const res = response();
  await sendTeamInvitation({
    user: { ...user, role: 'ADMIN' }, params: { teamId: 'team' },
    body: { recipientEmail: ' Student@Example.Test ' },
  }, res);
  assert.equal(res.statusCode, 201);
  assert.equal(res.body.data.userId, 'student');
  assert.equal(res.body.data.tenantId, 'tenant');
});

test('fixture client fetches every page', async () => {
  const originalFetch = global.fetch;
  const urls = [];
  global.fetch = async (url) => {
    urls.push(url);
    return {
      ok: true,
      json: async () => ({
        success: true,
        data: urls.length === 1 ? Array.from({ length: 100 }, (_, id) => ({ id })) : [{ id: 100 }],
      }),
    };
  };
  try {
    const fixtures = await api.sports.getFixtures();
    assert.equal(fixtures.length, 101);
    assert.match(urls[0], /page=1/);
    assert.match(urls[1], /page=2/);
  } finally {
    global.fetch = originalFetch;
  }
});

test('payment creation enforces the event fee and prevents duplicate active payments', async () => {
  let existing = null;
  const tx = {
    $queryRaw: async () => [],
    sportsRegistration: {
      findFirst: async () => ({ userId: 'student', eventFee: 500, event: { tenantId: 'tenant' } }),
      updateMany: async () => ({ count: 1 }),
    },
    sportsRegistrationPayment: {
      findFirst: async () => existing,
      create: async ({ data }) => ({ id: 'payment', ...data }),
      aggregate: async () => ({ _sum: { amount: null } }),
      count: async () => 0,
    },
  };
  prisma.$transaction = (callback) => callback(tx);
  const request = { user, body: { registrationId: 'reg', amount: 1 } };
  const invalid = response();
  await createPaymentRecord(request, invalid);
  assert.equal(invalid.statusCode, 400);
  request.body.amount = 500;
  existing = { id: 'existing' };
  const duplicate = response();
  await createPaymentRecord(request, duplicate);
  assert.equal(duplicate.statusCode, 409);
  existing = null;
  const created = response();
  await createPaymentRecord(request, created);
  assert.equal(created.statusCode, 201);
  assert.equal(created.body.data.amount.toString(), '500');
});

test('payment approval synchronizes the individual registration status', async () => {
  let status;
  let notification;
  const payment = { id: 'payment', registrationId: 'reg', status: 'SUBMITTED' };
  prisma.sportsRegistrationPayment = { findFirst: async () => payment };
  prisma.$transaction = (callback) => callback({
    $queryRaw: async () => [],
    sportsRegistration: {
      findFirst: async () => ({ eventFee: 500, userId: 'student', event: { title: 'Football' } }),
      updateMany: async ({ data }) => { status = data.paymentStatus; return { count: 1 }; },
    },
    sportsRegistrationPayment: {
      updateMany: async () => ({ count: 1 }),
      aggregate: async () => ({ _sum: { amount: new Prisma.Decimal(500) } }),
      count: async () => 0,
      findFirst: async () => ({ ...payment, status: 'APPROVED' }),
    },
    notification: { create: async ({ data }) => { notification = data; return data; } },
  });

  const res = response();
  await approvePayment({
    user: { ...user, role: 'ADMIN' }, params: { paymentId: 'payment' }, body: {},
  }, res);
  assert.equal(res.statusCode, 200);
  assert.equal(status, 'PAID');
  assert.equal(notification.recipientId, 'student');
  assert.equal(notification.type, 'PAYMENT_STATUS_CHANGE');
});

test('payment rejection updates the registration and requires an administrator', async () => {
  const forbidden = response();
  await rejectPayment({ user, params: { paymentId: 'payment' }, body: { rejectedReason: 'Invalid slip' } }, forbidden);
  assert.equal(forbidden.statusCode, 403);
  let status;
  let notification;
  const payment = { id: 'payment', registrationId: 'reg', status: 'SUBMITTED' };
  prisma.sportsRegistrationPayment = { findFirst: async () => payment };
  prisma.$transaction = (callback) => callback({
    $queryRaw: async () => [],
    sportsRegistration: {
      findFirst: async () => ({ eventFee: 500, userId: 'student', event: { title: 'Football' } }),
      updateMany: async ({ data }) => { status = data.paymentStatus; return { count: 1 }; },
    },
    sportsRegistrationPayment: {
      updateMany: async ({ data }) => {
        assert.equal(data.rejectedReason, 'Invalid slip');
        return { count: 1 };
      },
      aggregate: async () => ({ _sum: { amount: null } }),
      count: async ({ where }) => where.status === 'REJECTED' ? 1 : 0,
      findFirst: async () => ({ ...payment, status: 'REJECTED' }),
    },
    notification: { create: async ({ data }) => { notification = data; return data; } },
  });
  const res = response();
  await rejectPayment({ user: { ...user, role: 'ADMIN' }, params: { paymentId: 'payment' },
    body: { rejectedReason: 'Invalid slip' } }, res);
  assert.equal(res.statusCode, 200);
  assert.equal(status, 'FAILED');
  assert.equal(notification.title, 'Payment rejected');
});

test('cancellation preserves registrations that have payment records', async () => {
  let deleted = false;
  prisma.$transaction = (callback) => callback({
    $queryRaw: async () => [],
    sportsRegistration: {
      findFirst: async ({ where }) => {
        assert.equal(where.userId, 'student');
        assert.equal(where.event.tenantId, 'tenant');
        return { id: 'reg' };
      },
      deleteMany: async () => { deleted = true; return { count: 1 }; },
    },
    sportsRegistrationPayment: { count: async () => 1 },
  });
  const res = response();
  await cancelSportsRegistration({ user, params: { registrationId: 'reg' } }, res);
  assert.equal(res.statusCode, 409);
  assert.equal(deleted, false);
});

test('sports analytics requires a tenant administrator and scopes registrations through their event', async () => {
  const forbidden = response();
  await analytics.getRegistrationAnalytics({ user, query: {} }, forbidden, assert.fail);
  assert.equal(forbidden.statusCode, 403);

  const whereClauses = [];
  prisma.sportsRegistration = {
    groupBy: async ({ by, where }) => {
      whereClauses.push(where);
      return by[0] === 'eventId'
        ? [{ eventId: 'event', _count: { id: 2 } }]
        : [{ status: 'PENDING', _count: { id: 2 } }];
    },
  };
  prisma.sportsEvent = {
    findMany: async ({ where }) => {
      assert.equal(where.tenantId, 'tenant');
      return [{ id: 'event', title: 'Football', maxParticipants: 4 }];
    },
  };
  const res = response();
  await analytics.getRegistrationAnalytics({
    user: { ...user, role: 'ADMIN' },
    query: { startDate: '2026-01-01', endDate: '2026-12-31' },
  }, res, assert.fail);
  assert.equal(res.body.totalRegistrations, 2);
  assert.equal(res.body.bySport[0].capacityPercentage, 50);
  assert.ok(whereClauses.every(where => where.event.tenantId === 'tenant'));
  assert.ok(whereClauses.every(where => where.createdAt.gte && where.createdAt.lte));
});

test('sports analytics aggregates daily trends and rejects invalid date ranges', async () => {
  const bad = response();
  await analytics.getDateWiseAnalytics({
    user: { ...user, role: 'ADMIN' }, query: { startDate: 'invalid' },
  }, bad, assert.fail);
  assert.equal(bad.statusCode, 400);
  prisma.sportsFixture = {
    findMany: async ({ where }) => {
      assert.equal(where.tenantId, 'tenant');
      return [{ date: new Date('2026-01-01T10:00:00Z') }, { date: new Date('2026-01-01T15:00:00Z') }];
    },
  };
  const res = response();
  await analytics.getDateWiseAnalytics({
    user: { ...user, role: 'ADMIN' }, query: { metric: 'fixtures' },
  }, res, assert.fail);
  assert.deepEqual(res.body.data, [{ date: '2026-01-01', count: 2 }]);
});
