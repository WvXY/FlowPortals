// Local Python transport. Vite substitutes the in-browser engine for static builds.
export async function request(path, data, signal) {
  // Python prepare already accepts multiple openings between two rooms.
  if (path === 'maze') path = 'prepare';
  const response = await fetch(`/api/${path}`, {
    method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(data), signal,
  });
  const type = response.headers.get('Content-Type')?.split(';')[0];
  if (response.ok && path === 'optimize' && type === 'application/x-ndjson') return response;
  if (type !== 'application/json') throw new Error('Could not reach the optimizer. Check that the FlowPortals server is running.');
  const value = await response.json();
  if (value.error) throw new Error(value.error);
  if (!response.ok || path === 'optimize') throw new Error('Unexpected optimizer response. Please try again.');
  return value;
}
