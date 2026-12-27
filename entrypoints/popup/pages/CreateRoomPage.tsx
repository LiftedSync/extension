import { useState, useEffect } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Field, FieldLabel, useFieldId } from '@/components/ui/field';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { ArrowLeft } from 'lucide-react';
import {SiYoutube, SiCrunchyroll, SiNetflix} from 'react-icons/si';
import {FaAmazon} from 'react-icons/fa6';
import type { Platform } from '@/lib/types';

interface CreateRoomPageProps {
  onBack: () => void;
  onCreateRoom: (userName: string, platform: Platform) => void;
  isLoading: boolean;
  initialPlatform?: Platform | null;
}

function FieldInput(props: React.ComponentPropsWithoutRef<typeof Input>) {
  const id = useFieldId();
  return <Input id={id} {...props} />;
}

export function CreateRoomPage({ onBack, onCreateRoom, isLoading, initialPlatform }: CreateRoomPageProps) {
  const [userName, setUserName] = useState('');
  const [platform, setPlatform] = useState<Platform>(initialPlatform ?? 'crunchyroll');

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
    onCreateRoom(userName.trim(), platform);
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
        <h1 className="text-xl font-bold text-foreground">Create Room</h1>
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

        <Field>
          <FieldLabel>Platform</FieldLabel>
          <ToggleGroup
            type="single"
            value={platform}
            onValueChange={(value) => value && setPlatform(value as Platform)}
            className="grid grid-cols-2 gap-3"
            disabled={isLoading}
          >
            <ToggleGroupItem
              value="crunchyroll"
              variant="outline"
              className="flex flex-col items-center justify-center gap-2 h-20 data-[state=on]:border-foreground data-[state=on]:bg-accent"
            >
              <SiCrunchyroll className="w-6 h-6" />
              <span className="text-sm font-medium">Crunchyroll</span>
            </ToggleGroupItem>
            <ToggleGroupItem
                value="youtube"
                variant="outline"
                className="flex flex-col items-center justify-center gap-2 h-20 data-[state=on]:border-foreground data-[state=on]:bg-accent"
            >
              <SiYoutube className="w-6 h-6" />
              <span className="text-sm font-medium">YouTube</span>
            </ToggleGroupItem>
            <ToggleGroupItem
              value="netflix"
              variant="outline"
              className="flex flex-col items-center justify-center gap-2 h-20 data-[state=on]:border-foreground data-[state=on]:bg-accent"
            >
              <SiNetflix className="w-6 h-6" />
              <span className="text-sm font-medium">Netflix</span>
            </ToggleGroupItem>
            <ToggleGroupItem
              value="primevideo"
              variant="outline"
              className="flex flex-col items-center justify-center gap-2 h-20 data-[state=on]:border-foreground data-[state=on]:bg-accent"
            >
              <FaAmazon className="w-6 h-6" />
              <span className="text-sm font-medium">Prime Video</span>
            </ToggleGroupItem>
          </ToggleGroup>
        </Field>

        <div className="flex-1" />

        <Button
          type="submit"
          className="w-full"
          disabled={isLoading}
        >
          {isLoading ? 'Creating...' : 'Create Room'}
        </Button>
      </form>
    </div>
  );
}
