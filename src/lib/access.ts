// Candidates and their messages never name the company on a confidential search
export const clientLabel = (req: { confidential?: boolean | null; clients?: { name: string } | null }) =>
  req.confidential ? 'our client' : (req.clients?.name ?? 'our client')
