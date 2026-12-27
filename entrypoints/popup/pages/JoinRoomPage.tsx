import { useState, useEffect } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Field, FieldLabel, FieldDescription, useFieldId } from '@/components/ui/field';
import { InputOTP, InputOTPGroup, InputOTPSlot } from '@/components/ui/input-otp';
import { ArrowLeft } from 'lucide-react';

// Custom regex pattern for letters only (A-Z)
const REGEXP_ONLY_CHARS = "^[A-Za-z]*$";

interface JoinRoomPageProps {
  onBack: () => void;
  onJoinRoom: (roomId: string, userName: string) => void;
  isLoading: boolean;
  error?: string;
}

function FieldInput(props: React.ComponentPropsWithoutRef<typeof Input>) {
  const id = useFieldId();
  return <Input id={id} {...props} />;
}

export function JoinRoomPage({ onBack, onJoinRoom, isLoading, error }: JoinRoomPageProps) {
  const [userName, setUserName] = useState('');
  const [roomCode, setRoomCode] = useState('');

  useEffect(() => {
    let cancelled = false;
    browser.storage.local.get('userName').then((result) => {
      const storedName = result.userName;
      if (!cancelled && typeof storedName === 'string' && storedName.trim()) {
        setUserName((prev) => prev || storedName);
      }
    }).catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (roomCode.length === 4) {
      onJoinRoom(roomCode.toUpperCase(), userName.trim());
    }
  };

  return (
    <div className="flex flex-col flex-1 p-6">
      <button
        onClick={onBack}
        className="flex items-center text-sm text-muted-foreground hover:text-foreground mb-4"
      >
        <ArrowLeft className="mr-1 h-4 w-4" />
        Back
      </button>

      <div className="space-y-2 mb-6">
        <h1 className="text-xl font-bold text-foreground">Join Room</h1>
      </div>

      <form onSubmit={handleSubmit} className="flex flex-col flex-1 space-y-4">
        <Field>
          <div className="flex items-center justify-between">
            <FieldLabel>Username</FieldLabel>
            <span className="text-xs text-muted-foreground font-normal">Optional</span>
          </div>
          <FieldInput
            value={userName}
            onChange={(e) => setUserName(e.target.value)}
            disabled={isLoading}
          />
        </Field>

        <Field invalid={!!error}>
          <FieldLabel>Room Code</FieldLabel>
          <InputOTP
            maxLength={4}
            value={roomCode}
            onChange={(value) => setRoomCode(value.toUpperCase())}
            disabled={isLoading}
            pattern={REGEXP_ONLY_CHARS}
            autoFocus
          >
            <InputOTPGroup>
              <InputOTPSlot index={0} className="h-14 w-14 text-lg font-mono font-bold" />
              <InputOTPSlot index={1} className="h-14 w-14 text-lg font-mono font-bold" />
              <InputOTPSlot index={2} className="h-14 w-14 text-lg font-mono font-bold" />
              <InputOTPSlot index={3} className="h-14 w-14 text-lg font-mono font-bold" />
            </InputOTPGroup>
          </InputOTP>
          {error && (
            <FieldDescription>
              {error}
            </FieldDescription>
          )}
        </Field>

        <div className="flex-1" />

        <Button
          type="submit"
          className="w-full"
          disabled={roomCode.length !== 4 || isLoading}
        >
          {isLoading ? 'Joining...' : 'Join Room'}
        </Button>
      </form>
    </div>
  );
}
