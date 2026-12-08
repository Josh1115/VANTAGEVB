// The real checkout and Stripe webhook code, with a fake Stripe and database:
// passes and packages must each use only their own database functions.
import { describe, it, expect, vi, beforeEach, beforeAll } from 'vitest';

const ONE = 'price_1TovYrR160jcuzTwbVuf4qUp';
const THREE = 'price_1TovZpR160jcuzTwW9jW8MzR';
const s = vi.hoisted(() => ({ rpc: [], created: [], env: {}, price: null, charge: null, profile: null, found: 1 }));

vi.mock('npm:stripe@14', () => ({
  default: class {
    webhooks = { constructEventAsync: async (body) => JSON.parse(body) };
    charges = { retrieve: async () => s.charge };
    prices = { retrieve: async (id) => ({ id, unit_amount: id === ONE ? 7999 : 18999, currency: 'usd', product: 'prod' }) };
    checkout = { sessions: {
      create: async (a) => { s.created.push(a); return { url: 'https://stripe.test' }; },
      listLineItems: async () => ({ data: [{ price: { id: s.price } }] }),
      list: async () => ({ data: [{ id: 'cs' }] }),
    } };
  },
}));
vi.mock('npm:@supabase/supabase-js@2', () => ({
  createClient: () => ({
    auth: { getUser: async () => ({ data: { user: { id: 'u1' } } }) },
    rpc: async (fn, args) => {
      s.rpc.push([fn, args]);
      return { data: fn.includes('season_passes') ? s.found : fn === 'add_plan_time' ? '2027-07-31' : [], error: null };
    },
    from: () => {
      const q = { select: () => q, eq: () => q, delete: () => q, insert: async () => ({ error: null }),
        maybeSingle: async () => ({ data: null }), single: async () => ({ data: s.profile }) };
      return q;
    },
  }),
}));

let webhook, checkout;
beforeAll(async () => {
  let handler;
  globalThis.Deno = { env: { get: (k) => s.env[k] }, serve: (h) => { handler = h; } };
  await import('../../../../supabase/functions/stripe-webhook/index.ts');
  webhook = handler;
  await import('../../../../supabase/functions/create-checkout/index.ts');
  checkout = handler;
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
beforeEach(() => Object.assign(s, { rpc: [], created: [], env: {}, price: ONE, found: 1,
  profile: { stripe_customer_id: 'cus', plan: '3_teams', plan_expires_at: '2099-01-01T00:00:00Z' } }));

const post = (h, body) => h(new Request('http://x', { method: 'POST', headers: { 'stripe-signature': 'x', Authorization: 'x' }, body: JSON.stringify(body) }));
const event = (type, object) => post(webhook, { id: 'evt', type, created: 1785542400, data: { object } });
const paid = (kind) => ({ id: 'cs', payment_status: 'paid', payment_intent: 'pi', customer: 'cus', metadata: { supabase_user_id: 'u1', plan: '1_team', ...(kind && { kind }) } });
const charge = (kind) => ({ id: 'ch', refunded: true, customer: 'cus', payment_intent: 'pi', metadata: kind ? { kind } : {} });
const called = () => s.rpc.map(([fn]) => fn);

describe('stripe-webhook: passes', () => {
  it('a purchase creates passes by the price paid, not the metadata', async () => {
    s.price = THREE;
    expect((await event('checkout.session.completed', paid('pass'))).status).toBe(200);
    expect(s.rpc).toEqual([['grant_season_passes', { p_user_id: 'u1', p_payment_id: 'pi', p_quantity: 3, p_paid_at: '2026-08-01T00:00:00.000Z' }]]);
  });
  it('refund, chargeback and won chargeback change only that payment', async () => {
    s.charge = charge('pass');
    await event('charge.refunded', s.charge);
    await event('charge.dispute.created', { charge: 'ch' });
    await event('charge.dispute.closed', { charge: 'ch', status: 'won' });
    expect(s.rpc).toEqual([
      ['remove_season_passes', { p_payment_id: 'pi', p_reason: 'refund' }],
      ['remove_season_passes', { p_payment_id: 'pi', p_reason: 'dispute' }],
      ['restore_season_passes', { p_payment_id: 'pi' }],
    ]);
  });
  it('a refund that arrives before its purchase asks Stripe to retry', async () => {
    s.found = 0;
    expect((await event('charge.refunded', charge('pass'))).status).toBe(500);
  });
});

describe('stripe-webhook: packages still use plan time only', () => {
  it('purchase, refund, chargeback, won chargeback', async () => {
    s.charge = charge();
    await event('checkout.session.completed', paid());
    await event('charge.refunded', s.charge);
    await event('charge.dispute.created', { charge: 'ch' });
    await event('charge.dispute.closed', { charge: 'ch', status: 'won' });
    expect(called()).toEqual(['add_plan_time', 'remove_plan_time', 'remove_plan_time', 'restore_plan_time']);
  });
});

describe('create-checkout', () => {
  it('passes cannot be bought while the switch is off', async () => {
    expect((await post(checkout, { plan: '1_team', kind: 'pass' })).status).toBe(400);
    expect(s.created).toHaveLength(0);
  });
  it('switch on: a 3-team package coach can buy 1 pass at the normal price', async () => {
    s.env.PASSES_ON = 'true';
    expect((await post(checkout, { plan: '1_team', kind: 'pass' })).status).toBe(200);
    expect(s.created[0]).toMatchObject({ line_items: [{ price: ONE, quantity: 1 }], metadata: { kind: 'pass' }, payment_intent_data: { metadata: { kind: 'pass' } } });
  });
  it('packages: still no downgrades, and a renewal is not marked as a pass', async () => {
    expect((await post(checkout, { plan: '1_team' })).status).toBe(400);
    expect((await post(checkout, { plan: '3_teams' })).status).toBe(200);
    expect(s.created[0].metadata).toEqual({ supabase_user_id: 'u1', plan: '3_teams' });
    expect(s.created[0].payment_intent_data).toBeUndefined();
  });
});
