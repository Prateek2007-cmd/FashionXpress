import React, { useState } from 'react';
import { useSEO } from '@/hooks/useSEO';
import { motion } from 'framer-motion';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { useToast } from '@/components/ui/use-toast';
import { Store, ShoppingBag } from 'lucide-react';
import { useQuery, useMutation } from '@tanstack/react-query';
import { getApiBaseUrl } from '@/lib/api-config';

export function PartnerWithUsPage() {
  useSEO({
    title: 'Partner With The Fashion Xpress | List Your Boutique in Adilabad',
    description: 'Partner with The Fashion Xpress to reach customers in Adilabad directly at home. Register your boutique or brand and grow sales through our home fashion visit network.',
    path: '/partner',
  });
  const { toast } = useToast();
  const [loading, setLoading] = useState(false);
  const [formData, setFormData] = useState({
    shopName: '',
    ownerName: '',
    phone: '',
    email: '',
    address: '',
    pincode: '',
    productsSold: ''
  });

  const API_BASE = getApiBaseUrl();

  const { data: content } = useQuery({
    queryKey: ['/api/content/partner_page'],
    queryFn: async () => {
      console.log("API_BASE:", API_BASE);
      console.log("Request URL:", `${API_BASE}/api/content/partner_page`);
      const res = await fetch(`${API_BASE}/api/content/partner_page`);
      if (!res.ok) return null;
      return res.json();
    }
  });

  const submitMutation = useMutation({
    mutationFn: async (data: typeof formData) => {
      console.log("API_BASE:", API_BASE);
      console.log("Request URL:", `${API_BASE}/api/partners`);
      const res = await fetch(`${API_BASE}/api/partners`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data)
      });
      if (!res.ok) { const d = await res.json().catch(() => ({})); throw new Error(d.error || 'Failed to submit'); }
      return res.json();
    },
    onSuccess: () => {
      toast({
        title: "Partnership Request Sent!",
        description: "Thank you for your interest. Our team will contact you shortly.",
      });
      setFormData({ shopName: '', ownerName: '', phone: '', email: '', address: '', pincode: '', productsSold: '' });
    },
    onError: () => {
      toast({ title: "Error", description: err.message || "Something went wrong. Please try again.", variant: "destructive" });
    }
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    submitMutation.mutate(formData);
  };

  return (
    <div className="max-w-7xl mx-auto px-6 py-12 md:py-20 min-h-screen">
      <div className="grid grid-cols-1 md:grid-cols-2 gap-16 items-center">
        {/* Left side: Image and Text */}
        <motion.div 
          initial={{ opacity: 0, x: -20 }}
          animate={{ opacity: 1, x: 0 }}
          transition={{ duration: 0.6 }}
          className="space-y-8"
        >
          <div>
            <div className="inline-block px-4 py-1.5 bg-primary/10 border border-primary/20 rounded-full text-primary text-sm font-medium tracking-wide mb-6">
              Grow Your Business
            </div>
            <h1 className="text-4xl md:text-5xl font-serif text-foreground mb-6 leading-tight">
              {content?.title || (
                <>Partner With <br /><span className="text-primary">The Fashion Xpress</span></>
              )}
            </h1>
            <p className="text-muted-foreground text-lg leading-relaxed">
              {content?.description || "Join our exclusive network of premium boutiques and fashion retailers. Reach more customers through our concierge home-visit service and expand your brand's presence."}
            </p>
          </div>

          <div className="relative rounded-2xl overflow-hidden aspect-[4/3] border border-border group">
            <div className="absolute inset-0 bg-gradient-to-t from-black/60 to-transparent z-10" />
            <img 
              src={content?.imageUrl || "https://images.unsplash.com/photo-1441984904996-e0b6ba687e04?q=80&w=2070&auto=format&fit=crop"} 
              alt="Premium Shopping Experience" 
              className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-700"
            />
            <div className="absolute bottom-6 left-6 z-20 flex items-center gap-3">
              <div className="w-12 h-12 rounded-full bg-primary/20 backdrop-blur-md flex items-center justify-center border border-primary/30">
                <ShoppingBag className="w-5 h-5 text-primary" />
              </div>
              <div className="text-foreground">
                <div className="font-semibold">Premium Retail</div>
                <div className="text-sm text-foreground/70">Elevate your reach</div>
              </div>
            </div>
          </div>
        </motion.div>

        {/* Right side: Form */}
        <motion.div 
          initial={{ opacity: 0, x: 20 }}
          animate={{ opacity: 1, x: 0 }}
          transition={{ duration: 0.6, delay: 0.2 }}
        >
          <div className="bg-card/30 backdrop-blur-md border border-border rounded-2xl p-8 md:p-12 shadow-2xl">
            <div className="mb-8 text-center">
              <Store className="w-10 h-10 text-primary mx-auto mb-4 opacity-80" />
              <h2 className="text-2xl font-serif text-foreground mb-2">Shop Details</h2>
              <p className="text-muted-foreground">Tell us about your boutique to get started.</p>
            </div>

            <form onSubmit={handleSubmit} className="space-y-6">
              <div className="space-y-2">
                <label className="text-sm font-medium text-foreground/90 uppercase tracking-widest text-xs">
                  Name of Shop
                </label>
                <Input 
                  required
                  placeholder="e.g. Elegance Boutique"
                  className="bg-card border-border focus:border-primary/50 text-foreground h-12"
                  value={formData.shopName}
                  onChange={(e) => setFormData({...formData, shopName: e.target.value})}
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-2">
                  <label className="text-sm font-medium text-foreground/90 uppercase tracking-widest text-xs">Owner Name</label>
                  <Input required placeholder="e.g. Ravi Kumar" className="bg-card border-border focus:border-primary/50 text-foreground h-12" value={formData.ownerName} onChange={(e) => setFormData({...formData, ownerName: e.target.value})} />
                </div>
                <div className="space-y-2">
                  <label className="text-sm font-medium text-foreground/90 uppercase tracking-widest text-xs">Mobile Number</label>
                  <Input required type="tel" placeholder="e.g. 9876543210" className="bg-card border-border focus:border-primary/50 text-foreground h-12" value={formData.phone} onChange={(e) => setFormData({...formData, phone: e.target.value})} />
                </div>
                <div className="space-y-2">
                  <label className="text-sm font-medium text-foreground/90 uppercase tracking-widest text-xs">Email (for login)</label>
                  <Input required type="email" placeholder="e.g. shop@gmail.com" className="bg-card border-border focus:border-primary/50 text-foreground h-12" value={formData.email} onChange={(e) => setFormData({...formData, email: e.target.value})} />
                </div>
                <div className="space-y-2">
                  <label className="text-sm font-medium text-foreground/90 uppercase tracking-widest text-xs">Pincode</label>
                  <Input required inputMode="numeric" placeholder="e.g. 504001" className="bg-card border-border focus:border-primary/50 text-foreground h-12" value={formData.pincode} onChange={(e) => setFormData({...formData, pincode: e.target.value})} />
                </div>
              </div>
              <div className="space-y-2">
                <label className="text-sm font-medium text-foreground/90 uppercase tracking-widest text-xs">Shop Address</label>
                <Input placeholder="Street, area, Adilabad" className="bg-card border-border focus:border-primary/50 text-foreground h-12" value={formData.address} onChange={(e) => setFormData({...formData, address: e.target.value})} />
              </div>

              <div className="space-y-2">
                <label className="text-sm font-medium text-foreground/90 uppercase tracking-widest text-xs">
                  What Do You Sell?
                </label>
                <Textarea 
                  required
                  placeholder="e.g. Premium women's dresses, designer ethnic wear, and luxury accessories..."
                  className="bg-card border-border focus:border-primary/50 text-foreground min-h-[120px] resize-none"
                  value={formData.productsSold}
                  onChange={(e) => setFormData({...formData, productsSold: e.target.value})}
                />
              </div>

              <Button 
                type="submit" 
                className="w-full h-12 tracking-widest uppercase text-sm mt-4"
                disabled={submitMutation.isPending}
              >
                {submitMutation.isPending ? 'Submitting...' : 'Submit Request'}
              </Button>
            </form>
          </div>
        </motion.div>
      </div>
    </div>
  );
}
