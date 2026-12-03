export function beginCustomerSignOut<T>(input: {
  startRequest: () => Promise<T>;
  navigateHome: () => void;
  onPending: () => void;
}) {
  input.onPending();
  let request: Promise<T>;
  try {
    request = input.startRequest();
  } catch (error) {
    input.navigateHome();
    return Promise.reject(error);
  }
  input.navigateHome();
  return request;
}
