import React, { useEffect, useState } from 'react';
import { useListMerchants } from '@workspace/api-client-react';
import { useQueryClient, useMutation } from '@tanstack/react-query';
import { format } from 'date-fns';
import { Loader2, UserPlus, Pencil, Trash2, Check, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useToast } from '@/components/ui/use-toast';
import { useAuth } from '@/context/AuthContext';
import { getApiBaseUrl } from '@/lib/api-config';
import { Link } from 'wouter';

type MerchantEditState = {
  name: string;
  email: string;
  phone: string;
};

export function AdminMerchantsPage() {
  const { data: merchants, isLoading } = useListMerchants();
  const [isCreating, setIsCreating] = useState(false);
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const { token } = useAuth();

  const [isAdding, setIsAdding] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editState, setEditState] = useState<MerchantEditState>({ name: '', email: '', phone: '' });
  const [deletingId, setDeletingId] = useState<number | null>(null);

  const [formData, setFormData] = useState({
    name: '', email: '', phone: '', password: '', commissionRate: ''
  });
  const [settings, setSettings] = useState<{ defaultCommissionRate: string; commissionBasis: string }>({ defaultCommissionRate: '', commissionBasis: 'before_platform_discount' });
  const [settingsSaving, setSettingsSaving] = useState(false);
  const [commissionEdits, setCommissionEdits] = useState<Record<number, string>>({});

  const API_BASE = getApiBaseUrl();
  useEffect(() => {
    fetch(`${API_BASE}/api/admin/commission-settings`, { headers: { Authorization: `Bearer ${token}` } })
      .then(r => r.ok ? r.json() : null)
      .then(d => { if (d) { setSettings({ defaultCommissionRate: String(d.defaultCommissionRate), commissionBasis: d.commissionBasis }); setFormData(f => f.commissionRate ? f : { ...f, commissionRate: String(d.defaultCommissionRate) }); } })
      .catch(() => {});
  }, [token]);
  const saveSettings = async () => {
    setSettingsSaving(true);
    try {
      const res = await fetch(`${API_BASE}/api/admin/commission-settings`, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ defaultCommissionRate: Number(settings.defaultCommissionRate), commissionBasis: settings.commissionBasis }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || 'Could not save commission settings');
      toast({ title: 'Commission settings saved', description: 'New default applies to new merchants; basis applies to future orders.' });
    } catch (err: any) { toast({ title: 'Error', description: err.message, variant: 'destructive' }); }
    finally { setSettingsSaving(false); }
  };

  const updateMutation = useMutation({
    mutationFn: async ({ id, data }: { id: number; data: Partial<MerchantEditState> }) => {
      const res = await fetch(`${API_BASE}/api/merchants/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` },
        body: JSON.stringify(data),
      });
      if (!res.ok) throw new Error('Failed to update merchant');
      return res.json();
    },
    onSuccess: () => {
      toast({ title: 'Success', description: 'Merchant updated.' });
      queryClient.invalidateQueries({ queryKey: ['/api/merchants'] });
      setEditingId(null);
    },
    onError: (err: any) => {
      toast({ title: 'Error', description: err.message, variant: 'destructive' });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: number) => {
      const res = await fetch(`${API_BASE}/api/merchants/${id}`, {
        method: 'DELETE',
        headers: { 'Authorization': `Bearer ${token}` },
      });
      if (!res.ok) throw new Error('Failed to delete merchant');
      return res.json();
    },
    onSuccess: () => {
      toast({ title: 'Deleted', description: 'Merchant removed.' });
      queryClient.invalidateQueries({ queryKey: ['/api/merchants'] });
      setDeletingId(null);
    },
    onError: (err: any) => {
      toast({ title: 'Error', description: err.message, variant: 'destructive' });
    },
  });

  const startEdit = (merchant: any) => {
    setEditingId(merchant.id);
    setEditState({ name: merchant.name, email: merchant.email, phone: merchant.phone || '' });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsCreating(true);
    try {
      const res = await fetch(`${API_BASE}/api/merchants`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` },
        body: JSON.stringify(formData),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Failed to create merchant');
      toast({ title: 'Success', description: `Merchant created at ${data.commissionRate ?? formData.commissionRate}% commission.` });
      queryClient.invalidateQueries({ queryKey: ['/api/merchants'] });
      setIsAdding(false);
      setFormData({ name: '', email: '', phone: '', password: '', commissionRate: settings.defaultCommissionRate });
    } catch (err: any) {
      toast({ title: 'Error', description: err.message, variant: 'destructive' });
    } finally { setIsCreating(false); }
  };

  const merchantAction = async (id: number, data: Record<string, unknown>, success: string) => {
    try {
      const res = await fetch(`${API_BASE}/api/merchants/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` },
        body: JSON.stringify(data),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || 'Action failed');
      toast({ title: 'Success', description: success });
      queryClient.invalidateQueries({ queryKey: ['/api/merchants'] });
    } catch (err: any) {
      toast({ title: 'Error', description: err.message, variant: 'destructive' });
    }
  };

  return (
    <div className="p-8 max-w-7xl mx-auto text-white">
      <div className="flex flex-wrap justify-between items-center gap-4 mb-5">
        <div>
          <h1 className="text-3xl font-serif mb-2">Merchants</h1>
          <p className="text-muted-foreground">Manage your merchants and product uploaders.</p>
        </div>
        <Button onClick={() => setIsAdding(true)} className="gap-2 shrink-0">
          <UserPlus className="w-4 h-4" /> Add Merchant
        </Button>
      </div>
      <div className="flex flex-wrap gap-2 mb-6">
        <Link href="/admin/merchants" className="px-3.5 py-2 rounded-full border text-xs font-semibold whitespace-nowrap transition-colors bg-primary/15 text-primary border-primary/30">Merchants</Link>
        <Link href="/admin/partners" className="px-3.5 py-2 rounded-full border text-xs font-semibold whitespace-nowrap transition-colors text-muted-foreground border-white/10 hover:text-white hover:bg-white/5">Partner Requests</Link>
        <Link href="/admin/brands" className="px-3.5 py-2 rounded-full border text-xs font-semibold whitespace-nowrap transition-colors text-muted-foreground border-white/10 hover:text-white hover:bg-white/5">Brands & Commission</Link>
      </div>

      <div className="bg-card/30 border border-white/10 rounded-xl p-5 mb-8 space-y-4">
        <div>
          <h2 className="text-lg font-serif text-primary">Commission Settings</h2>
          <p className="text-xs text-muted-foreground mt-1">Rate edits apply to future orders only — old orders and paid/unpaid past weeks keep the rate saved at order time.</p>
        </div>
        <div className="grid sm:grid-cols-3 gap-4 items-end">
          <div className="space-y-2">
            <label className="text-xs uppercase tracking-wider text-muted-foreground">Default commission % (new merchants)</label>
            <Input type="number" min="0" max="50" step="0.5" value={settings.defaultCommissionRate}
              onChange={e => setSettings({ ...settings, defaultCommissionRate: e.target.value })} className="bg-black/40 border-white/10" />
          </div>
          <div className="space-y-2">
            <label className="text-xs uppercase tracking-wider text-muted-foreground">Commission basis</label>
            <select value={settings.commissionBasis} onChange={e => setSettings({ ...settings, commissionBasis: e.target.value })}
              className="w-full h-10 px-3 rounded-md bg-black/40 border border-white/10 text-sm">
              <option value="before_platform_discount">Before platform discount</option>
              <option value="after_platform_discount">After platform discount</option>
            </select>
          </div>
          <Button onClick={saveSettings} disabled={settingsSaving}>{settingsSaving && <Loader2 className="w-4 h-4 animate-spin mr-2" />}Save Settings</Button>
        </div>
      </div>

      {isAdding && (
        <div className="bg-card/30 border border-white/10 rounded-xl p-6 mb-8">
          <h2 className="text-xl font-serif mb-6 text-primary">Create New Merchant Account</h2>
          <form onSubmit={handleSubmit} className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div className="space-y-2">
              <label className="text-xs uppercase tracking-wider text-muted-foreground">Full Name</label>
              <Input required value={formData.name} onChange={e => setFormData({ ...formData, name: e.target.value })} className="bg-black/40 border-white/10" placeholder="e.g. Zara Boutique" />
            </div>
            <div className="space-y-2">
              <label className="text-xs uppercase tracking-wider text-muted-foreground">Email</label>
              <Input required type="email" value={formData.email} onChange={e => setFormData({ ...formData, email: e.target.value })} className="bg-black/40 border-white/10" placeholder="zara@fashionxpress.com" />
            </div>
            <div className="space-y-2">
              <label className="text-xs uppercase tracking-wider text-muted-foreground">Phone Number</label>
              <Input required value={formData.phone} onChange={e => setFormData({ ...formData, phone: e.target.value })} className="bg-black/40 border-white/10" placeholder="+91 9876543210" />
            </div>
            <div className="space-y-2">
              <label className="text-xs uppercase tracking-wider text-muted-foreground">Initial Password</label>
              <Input required type="password" value={formData.password} onChange={e => setFormData({ ...formData, password: e.target.value })} className="bg-black/40 border-white/10" />
            </div>
            <div className="space-y-2">
              <label className="text-xs uppercase tracking-wider text-muted-foreground">Commission %</label>
              <Input required type="number" min="0" max="50" step="0.5" value={formData.commissionRate} onChange={e => setFormData({ ...formData, commissionRate: e.target.value })} className="bg-black/40 border-white/10" />
            </div>
            <div className="md:col-span-2 flex justify-end gap-3 mt-4">
              <Button type="button" variant="outline" onClick={() => setIsAdding(false)} className="border-white/20">Cancel</Button>
              <Button type="submit" disabled={isCreating}>
                {isCreating && <Loader2 className="w-4 h-4 animate-spin mr-2" />}
                Create Account
              </Button>
            </div>
          </form>
        </div>
      )}

      <div className="bg-card/30 border border-white/10 rounded-xl overflow-hidden">
        {isLoading ? (
          <div className="p-12 flex justify-center"><Loader2 className="w-8 h-8 animate-spin text-primary" /></div>
        ) : merchants?.length === 0 ? (
          <div className="p-12 text-center text-muted-foreground">No merchants found. Create one to get started.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] text-left text-sm">
              <thead className="bg-white/5 border-b border-white/10 text-muted-foreground uppercase tracking-wider">
                <tr>
                  <th className="p-4 font-medium whitespace-nowrap">Merchant Name</th>
                  <th className="p-4 font-medium whitespace-nowrap">Contact</th>
                  <th className="p-4 font-medium whitespace-nowrap">Commission %</th>
                  <th className="p-4 font-medium whitespace-nowrap">Joined</th>
                  <th className="p-4 font-medium text-right whitespace-nowrap">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {merchants?.map((merchant) => {
                  const isEditing = editingId === merchant.id;
                  const isDeleting = deletingId === merchant.id;

                  return (
                    <tr key={merchant.id} className={`transition-colors ${isEditing ? 'bg-primary/5' : 'hover:bg-white/5'}`}>
                      <td className="p-4">
                        {isEditing ? (
                          <Input
                            value={editState.name}
                            onChange={e => setEditState({ ...editState, name: e.target.value })}
                            className="bg-black/40 border-white/10 h-9 text-sm w-48"
                            placeholder="Name"
                          />
                        ) : (
                          <div className="flex items-center gap-3">
                            <div className="w-10 h-10 rounded-full bg-primary/20 overflow-hidden flex items-center justify-center border border-primary/30 shrink-0">
                              <span className="text-primary font-semibold text-lg">{merchant.name.charAt(0)}</span>
                            </div>
                            <span className="font-medium">{merchant.name}</span>
                            {(merchant as any).isActive === false && <span className="text-[10px] font-bold uppercase tracking-wider text-red-400 border border-red-500/30 rounded-full px-2 py-0.5">Suspended</span>}
                          </div>
                        )}
                      </td>
                      <td className="p-4 text-muted-foreground">
                        {isEditing ? (
                          <div className="space-y-1.5">
                            <Input value={editState.email} onChange={e => setEditState({ ...editState, email: e.target.value })} className="bg-black/40 border-white/10 h-9 text-sm w-56" placeholder="Email" />
                            <Input value={editState.phone} onChange={e => setEditState({ ...editState, phone: e.target.value })} className="bg-black/40 border-white/10 h-9 text-sm w-56" placeholder="Phone" />
                          </div>
                        ) : (
                          <>
                            <div className="mb-1">{merchant.email}</div>
                            <div>{merchant.phone}</div>
                          </>
                        )}
                      </td>
                      <td className="p-4 whitespace-nowrap">
                        <div className="flex items-center gap-2">
                          <Input type="number" min="0" max="50" step="0.5" className="bg-black/40 border-white/10 h-9 w-24 text-sm"
                            value={commissionEdits[merchant.id] ?? String((merchant as any).commissionRate ?? '')}
                            onChange={e => setCommissionEdits({ ...commissionEdits, [merchant.id]: e.target.value })} />
                          <Button size="sm" variant="outline" className="h-9 border-white/10 text-xs"
                            onClick={() => merchantAction(merchant.id, { commissionRate: Number(commissionEdits[merchant.id] ?? (merchant as any).commissionRate) }, `Commission updated for ${merchant.name}. Future orders only.`)}>
                            Save
                          </Button>
                        </div>
                        <div className="text-[11px] text-muted-foreground mt-1">Future orders only</div>
                      </td>
                      <td className="p-4 whitespace-nowrap text-muted-foreground">
                        {format(new Date(merchant.createdAt), 'MMM d, yyyy')}
                      </td>
                      <td className="p-4">
                        <div className="flex items-center justify-end gap-2">
                          {isEditing ? (
                            <>
                              <Button
                                size="sm" variant="outline"
                                className="h-8 w-8 p-0 border-green-500/30 text-green-500 hover:bg-green-500/10"
                                onClick={() => updateMutation.mutate({ id: merchant.id, data: editState })}
                                disabled={updateMutation.isPending}
                              >
                                {updateMutation.isPending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
                              </Button>
                              <Button
                                size="sm" variant="outline"
                                className="h-8 w-8 p-0 border-white/20 text-muted-foreground hover:bg-white/10"
                                onClick={() => setEditingId(null)}
                              >
                                <X className="w-3.5 h-3.5" />
                              </Button>
                            </>
                          ) : isDeleting ? (
                            <div className="flex items-center gap-2">
                              <span className="text-xs text-muted-foreground whitespace-nowrap">Sure?</span>
                              <Button
                                size="sm" variant="outline"
                                className="h-8 px-2 border-red-500/30 text-red-500 hover:bg-red-500/10 text-xs"
                                onClick={() => deleteMutation.mutate(merchant.id)}
                                disabled={deleteMutation.isPending}
                              >
                                {deleteMutation.isPending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : 'Delete'}
                              </Button>
                              <Button
                                size="sm" variant="outline"
                                className="h-8 w-8 p-0 border-white/20 text-muted-foreground hover:bg-white/10"
                                onClick={() => setDeletingId(null)}
                              >
                                <X className="w-3.5 h-3.5" />
                              </Button>
                            </div>
                          ) : (
                            <>
                              <Button
                                size="sm" variant="outline"
                                className="h-8 w-8 p-0 border-white/10 text-muted-foreground hover:text-primary hover:border-primary/40 hover:bg-primary/5"
                                onClick={() => startEdit(merchant)}
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </Button>
                              <Button
                                size="sm" variant="outline"
                                className="h-8 px-2 border-white/10 text-muted-foreground hover:text-amber-400 hover:border-amber-500/40 hover:bg-amber-500/5 text-xs whitespace-nowrap"
                                onClick={() => {
                                  const pw = window.prompt(`New password for ${merchant.name} (min 8 characters). Share it with the merchant personally:`);
                                  if (pw) merchantAction(merchant.id, { password: pw }, 'Password reset. Share it with the merchant personally.');
                                }}
                              >Reset Password</Button>
                              <Button
                                size="sm" variant="outline"
                                className="h-8 px-2 border-white/10 text-muted-foreground hover:text-amber-400 hover:border-amber-500/40 hover:bg-amber-500/5 text-xs whitespace-nowrap"
                                onClick={() => merchantAction(merchant.id, { isActive: (merchant as any).isActive === false }, (merchant as any).isActive === false ? 'Merchant activated.' : 'Merchant suspended. Login blocked.')}
                              >{(merchant as any).isActive === false ? 'Activate' : 'Suspend'}</Button>
                              <Button
                                size="sm" variant="outline"
                                className="h-8 w-8 p-0 border-white/10 text-muted-foreground hover:text-red-500 hover:border-red-500/40 hover:bg-red-500/5"
                                onClick={() => setDeletingId(merchant.id)}
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </Button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
