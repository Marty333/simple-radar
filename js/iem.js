// The Iowa Environmental Mesonet answers at two addresses. Its own server was overloaded in December 2026
// and began to forward requests to the first one, at Cloudflare, which browsers refuse to follow.
const ADDRESSES = ['https://iem.weather.im', 'https://mesonet.agron.iastate.edu'];
let current = 0;

/** The address to use now. */
export const iem = () => ADDRESSES[current];

/** Call this when the address that was used let us down; the next request goes to the other one. */
export function switchFrom(address) {
  if (address === iem()) current = (current + 1) % ADDRESSES.length;
}
