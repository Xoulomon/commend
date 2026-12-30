import { app } from '#lib/server/app.ts';

/** Without a deposit account there is nobody to pay by QR code. */
export const load = ({ params }) => ({
  isQrOn: app().chains.some(
    ({ network, depositAddress }) => network.name === params.network && depositAddress !== null,
  ),
});
