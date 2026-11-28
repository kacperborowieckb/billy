export interface FakeRegisteredClient {
  readonly clientId: string;
  readonly clientSecret?: string;
  readonly method: "client_secret_basic" | "client_secret_post" | "none";
}

export const authenticatesFakeClient = (
  { clientId, clientSecret = "", method }: FakeRegisteredClient,
  request: Request,
  form: URLSearchParams
) => {
  const header = request.headers.get("Authorization");
  const posted = form.get("client_secret");
  if (form.get("client_id") !== clientId) {
    return false;
  }
  switch (method) {
    case "client_secret_basic": {
      return (
        header === `Basic ${btoa(`${clientId}:${clientSecret}`)}` &&
        posted === null
      );
    }
    case "client_secret_post": {
      return header === null && posted === clientSecret;
    }
    default: {
      return header === null && posted === null;
    }
  }
};
