// Return only Google's public verification keys. No user input or credentials.
export default async function keys(req,res) {
  if (req.method!=="GET") return res.status(405).end();
  try {
    const response=await fetch("https://www.googleapis.com/oauth2/v3/certs", {
      redirect:"error",signal:AbortSignal.timeout(8000)
    });
    if (!response.ok) throw Error();
    const {keys}=await response.json();
    if (!Array.isArray(keys) || !keys.length) throw Error();
    res.setHeader("Cache-Control","public, max-age=60, s-maxage=300");
    return res.status(200).json({keys});
  } catch { return res.status(503).json({error:"Google keys unavailable."}); }
}
