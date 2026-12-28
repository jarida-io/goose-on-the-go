import { readRemovedMember } from '../removed-member';

it('reads the devices signed out by name, and how many are linked to nobody', () => {
  expect(readRemovedMember({ signed_out: { devices: [{ id: 'd1', name: 'Ada’s phone' }] }, unlinked_devices: 1 }))
    .toEqual({ signedOut: ['Ada’s phone'], unlinked: 1 });
  expect(readRemovedMember({ signed_out: { devices: [] } })).toEqual({ signedOut: [], unlinked: 0 });
});

it.each([[undefined], [null], [{ deleted: true }], [{ signed_out: null, unlinked_devices: 'two' }]])(
  'takes %j as a Pond that signed nobody out',
  (body) => expect(readRemovedMember(body)).toEqual({ signedOut: null, unlinked: 0 }),
);
