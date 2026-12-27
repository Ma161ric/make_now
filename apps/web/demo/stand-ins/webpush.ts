/** Stand-in for api/_lib/webpush: the demo server answers push requests itself. */
const notInDemo = async (): Promise<never> => {
  throw new Error('Not available in the demo');
};
export const vapid = notInDemo;
export const saveSubscription = notInDemo;
export const removeSubscription = notInDemo;
export const pushToUser = notInDemo;
export const countDevices = notInDemo;
export const isPushEndpoint = () => false;
