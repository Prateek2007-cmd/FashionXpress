import React, { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { format } from 'date-fns';
import { Check, X, Clock, Loader2 } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { Button } from '@/components/ui/button';
import { useToast } from '@/components/ui/use-toast';
import { getApiBaseUrl } from '@/lib/api-config';
import { Link } from 'wouter';

type PartnerRequest = {
  id: number;
  shopName: string;
  productsSold: string;
  ownerName?: string | null;
  phone?: string | null;
  email?: string | null;
  address?: string | null;
  pincode?: string | null;
  status: 'pending' | 'reviewed' | 'approved' | 'rejected';
  createdAt: string;
};

export function AdminPartnersPage() {
  const { token } = useAuth();
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const API_BASE = getApiBaseUrl();
  const [approving, setApproving] = useState<PartnerRequest | null>(null);
  const [approvePassword, setApprovePassword] = useState('');
  const [approveCommission, setApproveCommission] = useState('10');

  const { data: requests, isLoading } = useQuery<PartnerRequest[]>({
    queryKey: ['/api/partners'],
    queryFn: async () => {
      console.log("API_BASE:", API_BASE);
      console.log("Request URL:", `${API_BASE}/api/partners`);
      const res = await fetch(`${API_BASE}/api/partners`, {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      if (!res.ok) throw new Error('Failed to fetch requests');
      return res.json();
    }
  });

  const updateStatusMutation = useMutation({
    mutationFn: async ({ id, status }: { id: number, status: string }) => {
      console.log("API_BASE:", API_BASE);
      console.log("Request URL:", `${API_BASE}/api/partners/${id}`);
      const res = await fetch(`${API_BASE}/api/partners/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` },
        body: JSON.stringify({ status })
      });
      if (!res.ok) throw new Error('Failed to update status');
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['/api/partners'] });
      toast({ title: "Success", description: "Status updated successfully." });
    },
    onError: (err: Error) => {
      toast({ title: "Error", description: err.message, variant: "destructive" });
    }
  });

  const approveCreateMutation = useMutation({
    mutationFn: async () => {
      const res = await fetch(`${API_BASE}/api/partners/${approving!.id}/approve`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` },
        body: JSON.stringify({ password: approvePassword, commissionRate: approveCommission }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Failed to create merchant');
      return data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['/api/partners'] });
      queryClient.invalidateQueries({ queryKey: ['/api/merchants'] });
      toast({ title: 'Merchant created', description: 'Share the login email and password with the merchant personally.' });
      setApproving(null); setApprovePassword(''); setApproveCommission('10');
    },
    onError: (err: Error) => toast({ title: 'Error', description: err.message, variant: 'destructive' }),
  });

  if (isLoading) {
    return <div className="flex h-full items-center justify-center"><Loader2 className="w-8 h-8 animate-spin text-primary" /></div>;
  }

  return (
    <div className="p-8 max-w-7xl mx-auto text-white">
      <div className="mb-5">
        <h1 className="text-3xl font-serif mb-2">Partner Requests</h1>
        <p className="text-muted-foreground">Manage incoming boutique and retail partnership requests.</p>
      </div>
      <div className="flex flex-wrap gap-2 mb-6">
        <Link href="/admin/merchants" className="px-3.5 py-2 rounded-full border text-xs font-semibold whitespace-nowrap transition-colors text-muted-foreground border-white/10 hover:text-white hover:bg-white/5">Merchants</Link>
        <Link href="/admin/partners" className="px-3.5 py-2 rounded-full border text-xs font-semibold whitespace-nowrap transition-colors bg-primary/15 text-primary border-primary/30">Partner Requests</Link>
        <Link href="/admin/brands" className="px-3.5 py-2 rounded-full border text-xs font-semibold whitespace-nowrap transition-colors text-muted-foreground border-white/10 hover:text-white hover:bg-white/5">Brands & Commission</Link>
      </div>

      <div className="bg-card/30 border border-white/10 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-left text-sm">
            <thead className="bg-white/5 border-b border-white/10 text-muted-foreground uppercase tracking-wider">
              <tr>
                <th className="p-4 font-medium whitespace-nowrap">Shop Details</th>
                <th className="p-4 font-medium whitespace-nowrap">Products Sold</th>
                <th className="p-4 font-medium whitespace-nowrap">Date</th>
                <th className="p-4 font-medium whitespace-nowrap">Status</th>
                <th className="p-4 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {requests?.length === 0 ? (
                <tr>
                  <td colSpan={5} className="p-8 text-center text-muted-foreground">No partner requests found.</td>
                </tr>
              ) : (
                requests?.map((req) => (
                  <tr key={req.id} className="hover:bg-white/5 transition-colors">
                    <td className="p-4">
                      <div className="font-medium text-base">{req.shopName}</div>
                      {req.ownerName && <div className="text-xs text-muted-foreground">{req.ownerName}</div>}
                      {req.phone && <div className="text-xs text-muted-foreground">{req.phone}</div>}
                      {req.email && <div className="text-xs text-muted-foreground">{req.email}</div>}
                      {(req.address || req.pincode) && <div className="text-xs text-muted-foreground">{[req.address, req.pincode].filter(Boolean).join(' · ')}</div>}
                      {!req.email && <div className="text-xs text-amber-400">Old request — no contact details</div>}
                    </td>
                    <td className="p-4 text-muted-foreground max-w-xs truncate">
                      {req.productsSold}
                    </td>
                    <td className="p-4 whitespace-nowrap text-muted-foreground">
                      {format(new Date(req.createdAt), 'MMM d, yyyy')}
                    </td>
                    <td className="p-4">
                      <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium border ${
                        req.status === 'approved' ? 'bg-green-500/10 text-green-500 border-green-500/20' :
                        req.status === 'rejected' ? 'bg-red-500/10 text-red-500 border-red-500/20' :
                        req.status === 'reviewed' ? 'bg-blue-500/10 text-blue-500 border-blue-500/20' :
                        'bg-amber-500/10 text-amber-500 border-amber-500/20'
                      }`}>
                        {req.status === 'approved' && <Check className="w-3 h-3" />}
                        {req.status === 'rejected' && <X className="w-3 h-3" />}
                        {req.status === 'pending' && <Clock className="w-3 h-3" />}
                        {req.status.charAt(0).toUpperCase() + req.status.slice(1)}
                      </span>
                    </td>
                    <td className="p-4 flex items-center justify-end gap-2">
                      {req.status !== 'approved' && (
                        <Button 
                          size="sm" 
                          variant="outline" 
                          className="h-8 border-green-500/30 text-green-500 hover:bg-green-500/10 hover:text-green-400"
                          onClick={() => req.email ? setApproving(req) : updateStatusMutation.mutate({ id: req.id, status: 'approved' })}
                          disabled={updateStatusMutation.isPending}
                        >
                          {req.email ? 'Approve & Create' : 'Approve'}
                        </Button>
                      )}
                      {req.status !== 'rejected' && (
                        <Button 
                          size="sm" 
                          variant="outline" 
                          className="h-8 border-red-500/30 text-red-500 hover:bg-red-500/10 hover:text-red-400"
                          onClick={() => updateStatusMutation.mutate({ id: req.id, status: 'rejected' })}
                          disabled={updateStatusMutation.isPending}
                        >
                          Reject
                        </Button>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {approving && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <div className="w-full max-w-md rounded-2xl border border-white/10 bg-card p-6 space-y-4">
            <h2 className="text-xl font-serif">Create merchant: {approving.shopName}</h2>
            <p className="text-sm text-muted-foreground">Login email: {approving.email}. Set an initial password (min 8 characters) and share it with the merchant personally. It will not be shown again.</p>
            <div className="space-y-2">
              <label className="text-xs uppercase tracking-wider text-muted-foreground">Initial Password</label>
              <input type="password" value={approvePassword} onChange={e => setApprovePassword(e.target.value)} className="w-full h-11 rounded-lg bg-black/40 border border-white/10 px-3" />
            </div>
            <div className="space-y-2">
              <label className="text-xs uppercase tracking-wider text-muted-foreground">Commission %</label>
              <input type="number" min="0" max="50" step="0.5" value={approveCommission} onChange={e => setApproveCommission(e.target.value)} className="w-full h-11 rounded-lg bg-black/40 border border-white/10 px-3" />
            </div>
            <div className="flex justify-end gap-3">
              <Button variant="outline" onClick={() => setApproving(null)}>Cancel</Button>
              <Button disabled={approvePassword.length < 8 || approveCreateMutation.isPending} onClick={() => approveCreateMutation.mutate()}>
                {approveCreateMutation.isPending ? 'Creating…' : 'Approve & Create Merchant'}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
