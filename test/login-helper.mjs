// For the tests: the cookie of a browser that logged in.
import { makeToken } from "../src/login.js";
export const cookieFor = async (pass) => (pass ? { Cookie: `__Host-teto=${await makeToken({ APP_PASSWORD: pass })}` } : {});
