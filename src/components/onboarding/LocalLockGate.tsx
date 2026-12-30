'use client';

import * as React from 'react';
import { ShieldCheck, Unlock, RefreshCcw } from 'lucide-react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  getLocalProfile,
  isSessionUnlocked,
  unlockSession,
  hashPinSha256,
  saveLocalProfile,
} from './local-profile';

function subscribeLockStorage(callback: () => void) {
  if (typeof window === 'undefined') return () => {};
  window.addEventListener('storage', callback);
  return () => window.removeEventListener('storage', callback);
}

function getLockSnapshot(): boolean {
  if (typeof window === 'undefined') return false;
  if (window.location.search.includes('demo=1')) return false;
  const profile = getLocalProfile();
  return Boolean(profile?.hasLocalLock && !isSessionUnlocked());
}

function getServerLockSnapshot(): boolean {
  return false;
}

export interface LocalLockGateProps {
  children: React.ReactNode;
  demoMode?: boolean;
}

/**
 * Access gate that blocks the UI if a local PIN/password is set but not
 * yet unlocked in the current session. Always allows Demo Mode.
 */
export function LocalLockGate({
  children,
  demoMode = false,
}: LocalLockGateProps) {
  const lockedFromStorage = React.useSyncExternalStore(
    subscribeLockStorage,
    getLockSnapshot,
    getServerLockSnapshot,
  );
  const [sessionOverrideUnlocked, setSessionOverrideUnlocked] =
    React.useState(false);
  const [pin, setPin] = React.useState('');
  const [isVerifying, setIsVerifying] = React.useState(false);

  const isLocked = !demoMode && lockedFromStorage && !sessionOverrideUnlocked;

  if (!isLocked) {
    return <>{children}</>;
  }

  async function handleUnlock(e: React.FormEvent) {
    e.preventDefault();
    setIsVerifying(true);
    try {
      const profile = getLocalProfile();
      if (!profile?.pinHashSha256) {
        setSessionOverrideUnlocked(true);
        return;
      }

      const hashed = await hashPinSha256(pin);
      if (hashed === profile.pinHashSha256) {
        unlockSession();
        setSessionOverrideUnlocked(true);
        toast.success('Carteira desbloqueada com sucesso.');
      } else {
        toast.error('PIN ou Senha local incorreta.');
      }
    } catch {
      toast.error('Erro ao verificar PIN. Tente novamente.');
    } finally {
      setIsVerifying(false);
    }
  }

  function handleResetLock() {
    if (
      confirm(
        'Deseja realmente remover a trava local? Isso removerá o PIN do seu perfil, mas NÃO apagará os dados da sua carteira.',
      )
    ) {
      const profile = getLocalProfile();
      if (profile) {
        saveLocalProfile({
          ...profile,
          hasLocalLock: false,
          pinHashSha256: undefined,
        });
        setSessionOverrideUnlocked(true);
        toast.success('Trava local removida. Você pode reativá-la no futuro.');
      }
    }
  }

  return (
    <div
      data-testid="local-lock-gate"
      className="fixed inset-0 z-[100] flex items-center justify-center bg-background p-4 animate-in fade-in duration-300"
    >
      <div className="w-full max-w-sm space-y-6 text-center">
        <div className="mx-auto flex size-16 items-center justify-center rounded-full bg-primary/10 text-primary">
          <ShieldCheck aria-hidden="true" className="size-8" />
        </div>
        <div className="space-y-2">
          <h1 className="text-2xl font-semibold tracking-tight">
            Carteira Protegida
          </h1>
          <p className="text-sm text-muted-foreground">
            Informe seu PIN ou Senha local para desbloquear o acesso.
          </p>
          <p className="mt-2 text-xs text-muted-foreground/80">
            O PIN local é um <strong>Bloqueio de Tela Opcional</strong> de conveniência: protege o
            acesso neste navegador, mas não criptografa os dados. Para criptografia real de
            arquivo, use <a href="#encrypted-backup-section" className="underline">Backup Criptografado (.aportelab.enc)</a> nas
            Configurações.
          </p>
        </div>

        <form
          onSubmit={(e) => void handleUnlock(e)}
          className="space-y-4 text-left"
        >
          <div className="space-y-1.5">
            <Label htmlFor="local-lock-pin">PIN / Senha Local</Label>
            <Input
              id="local-lock-pin"
              data-testid="local-lock-pin-input"
              type="password"
              value={pin}
              onChange={(e) => setPin(e.target.value)}
              placeholder="Digite sua senha"
              required
              disabled={isVerifying}
            />
          </div>
          <Button
            type="submit"
            data-testid="local-lock-unlock-button"
            className="w-full"
            disabled={isVerifying}
          >
            {isVerifying ? (
              'Verificando...'
            ) : (
              <>
                <Unlock aria-hidden="true" className="mr-2 size-4" />
                Desbloquear Carteira
              </>
            )}
          </Button>
        </form>

        <div className="pt-2">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={handleResetLock}
            className="text-muted-foreground hover:text-destructive"
          >
            <RefreshCcw aria-hidden="true" className="mr-2 size-4" />
            Esqueci meu PIN / Redefinir
          </Button>
        </div>
      </div>
    </div>
  );
}
