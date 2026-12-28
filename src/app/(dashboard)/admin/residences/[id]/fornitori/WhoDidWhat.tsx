'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Button } from '@/components/ui/Button'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/Table'
import { useToast } from '@/components/ui/Toast'
import { confirmSupplierProposal, type SupplierProposalExpectation } from '../documenti/actions'

/** Testi già composti dal server. `pending` è quello che il server deve ritrovare uguale quando si conferma. */
export type WorkRow = {
  key: string
  work: string
  company: string | null
  source: string
  documentUrl: string | null
  pending: { documentId: string; expected: SupplierProposalExpectation; note: string } | null
}

/** Chi ha fatto cosa: le ditte confermate e quelle che CasaZero ha letto nei documenti e aspettano un sì. */
export function WhoDidWhat({ rows }: { rows: WorkRow[] }) {
  const router = useRouter()
  const { showToast } = useToast()
  const [error, setError] = useState<{ key: string; text: string } | null>(null)
  const [isPending, startTransition] = useTransition()

  function confirm(row: WorkRow) {
    if (!row.pending) return
    const { documentId, expected } = row.pending
    setError(null)
    startTransition(async () => {
      try {
        const r = await confirmSupplierProposal({ documentId, expected })
        if ('error' in r) { setError({ key: row.key, text: r.error }); return }
        showToast('success', 'Ditta confermata.')
        router.refresh()
      } catch (err) {
        console.error('[fornitori] conferma non riuscita', err)
        setError({ key: row.key, text: 'Non è stata salvata. Controlla la connessione e riprova.' })
      }
    })
  }

  return (
    <Table stack="xl">
      <TableHeader>
        <TableHead>Lavoro</TableHead>
        <TableHead>Ditta</TableHead>
        <TableHead>Vale per</TableHead>
        <TableHead>Da dove lo sappiamo</TableHead>
        <TableHead><span className="sr-only">Conferma</span></TableHead>
      </TableHeader>
      <TableBody>
        {rows.map(r => (
          <TableRow key={r.key}>
            <TableCell emphasis>{r.work}</TableCell>
            <TableCell label="Ditta">{r.company ?? <span className="text-neutral-500">Nessuna ditta</span>}</TableCell>
            <TableCell label="Vale per">{r.company ? 'Tutta la residenza' : '—'}</TableCell>
            <TableCell label="Da dove lo sappiamo">
              {r.source || '—'}
              {r.documentUrl && <> <a href={r.documentUrl} target="_blank" rel="noreferrer" className="text-brand-dark underline underline-offset-2">Apri</a></>}
              {r.pending && <span className="block text-neutral-500">{r.pending.note}</span>}
              {error?.key === r.key && <span role="alert" className="block text-status-overdue">{error.text}</span>}
            </TableCell>
            <TableCell label="Conferma">
              {r.pending
                ? <Button variant="secondary" size="table" disabled={isPending} aria-label={`Conferma ${r.company}`} onClick={() => confirm(r)}>Conferma</Button>
                : r.company ? 'Confermata' : '—'}
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  )
}
