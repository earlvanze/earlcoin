import React, { useState } from 'react';
    import { NavLink, useNavigate } from 'react-router-dom';
    import { motion, AnimatePresence } from 'framer-motion';
    import { Button } from '@/components/ui/button';
    import { LayoutDashboard, FileText, Briefcase, Repeat, LogIn, LogOut, ChevronsRight, HeartHandshake as Handshake, ShieldCheck, Search } from 'lucide-react';
    import { useAuth } from '@/contexts/SupabaseAuthContext';

    const navItems = [
      { to: '/', icon: Search, label: 'Marketplace' },
      { to: '/dashboard', icon: LayoutDashboard, label: 'Dashboard' },
      { to: '/proposals', icon: FileText, label: 'Proposals' },
      { to: '/portfolio', icon: Briefcase, label: 'Portfolio' },
      { to: '/trade', icon: Repeat, label: 'Trade property ASAs' },
      { to: '/delegate', icon: Handshake, label: 'Delegate' },
      { to: '/research', icon: Search, label: 'Market research' },
      { to: '/verification', icon: ShieldCheck, label: 'Verification' },
    ];

    const Sidebar = () => {
      const { session, signOut } = useAuth();
      const [isExpanded, setIsExpanded] = useState(true);
      const navigate = useNavigate();

      const handleLogin = () => navigate('/login');

      return (
        <>
          <aside className={`hidden md:flex flex-col ${isExpanded ? 'w-64' : 'w-20'} bg-card/40 backdrop-blur-lg border-r border-border/20 p-4 transition-all duration-300 ease-in-out shrink-0`}>
            <div className="flex items-center justify-between mb-10">
              <AnimatePresence>
                {isExpanded && (
                  <motion.div
                    initial={{ opacity: 0, x: -20 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: -20 }}
                    transition={{ duration: 0.3 }}
                    className="flex items-center gap-2"
                  >
                    <div aria-hidden="true" className="grid h-8 w-8 place-items-center rounded-md bg-emerald-400 text-sm font-black text-slate-950">fr</div>
                    <span className="text-xl font-bold text-white">fre.market</span>
                  </motion.div>
                )}
              </AnimatePresence>
              <Button variant="ghost" size="icon" onClick={() => setIsExpanded(!isExpanded)} className="text-muted-foreground hover:text-foreground">
                <ChevronsRight className={`transform transition-transform duration-300 ${isExpanded ? 'rotate-180' : ''}`} />
              </Button>
            </div>
            <nav className="flex-1 flex flex-col gap-2">
              {navItems.map((item) => (
                <NavLink
                  key={item.to}
                  to={item.to}
                  className={({ isActive }) =>
                    `flex items-center gap-4 p-3 rounded-lg transition-colors ${
                      isActive
                        ? 'bg-primary/15 text-emerald-300'
                        : 'text-muted-foreground hover:bg-accent/50 hover:text-foreground'
                    } ${!isExpanded ? 'justify-center' : ''}`
                  }
                >
                  <item.icon className="h-5 w-5" />
                  <AnimatePresence>
                    {isExpanded && (
                      <motion.span
                        initial={{ opacity: 0, width: 0 }}
                        animate={{ opacity: 1, width: 'auto' }}
                        exit={{ opacity: 0, width: 0 }}
                        transition={{ duration: 0.2 }}
                        className="font-medium whitespace-nowrap"
                      >
                        {item.label}
                      </motion.span>
                    )}
                  </AnimatePresence>
                </NavLink>
              ))}
            </nav>
            <div className="mt-auto">
              <Button onClick={session ? signOut : handleLogin} className={`w-full font-semibold ${!isExpanded ? 'p-0 justify-center' : 'justify-start'}`}>
                {session ? <LogOut className={`h-5 w-5 ${isExpanded ? 'mr-4' : ''}`} /> : <LogIn className={`h-5 w-5 ${isExpanded ? 'mr-4' : ''}`} />}
                <AnimatePresence>
                  {isExpanded && (
                    <motion.span
                      initial={{ opacity: 0, width: 0 }}
                      animate={{ opacity: 1, width: 'auto' }}
                      exit={{ opacity: 0, width: 0 }}
                      transition={{ duration: 0.2 }}
                      className="whitespace-nowrap"
                    >
                      {session ? 'Logout' : 'Login'}
                    </motion.span>
                  )}
                </AnimatePresence>
              </Button>
            </div>
          </aside>
          
          <nav className="md:hidden fixed bottom-0 left-0 right-0 bg-card/80 backdrop-blur-lg border-t border-border/20 z-50 pb-[env(safe-area-inset-bottom)]">
            <div
              className="flex overflow-x-auto overscroll-x-contain scroll-smooth [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
              aria-label="Mobile primary navigation"
            >
              {navItems.map((item) => (
                <NavLink
                  key={item.to}
                  to={item.to}
                  className={({ isActive }) =>
                    `flex basis-1/5 shrink-0 snap-start flex-col items-center justify-center px-1 py-2 transition-colors ${
                      isActive
                        ? 'text-primary'
                        : 'text-muted-foreground hover:text-foreground'
                    }`
                  }
                >
                  <item.icon className="h-6 w-6 mb-1 shrink-0" />
                  <span className="max-w-full truncate text-[10px] leading-tight">{item.label}</span>
                </NavLink>
              ))}
            </div>
          </nav>
        </>
      );
    };

    export default Sidebar;
