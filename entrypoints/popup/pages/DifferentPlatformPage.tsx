import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Switch } from '@/components/ui/switch';
import { Tooltip, TooltipContent, TooltipTrigger, TooltipProvider } from '@/components/ui/tooltip';
import { Copy, Check, LogOut, Users, LayoutDashboard, MonitorPlay, ArrowRightLeft } from 'lucide-react';
import { Avatar, AvatarImage, AvatarFallback } from '@/components/ui/avatar';
import type { Platform, UserInfo } from '@/lib/types';
import { getPlatformLabel } from '@/lib/platforms';
import { getTeamAvatar } from '@/lib/team-avatars';

interface DifferentPlatformPageProps {
  roomId: string;
  roomPlatform: Platform;
  currentPlatform: Platform;
  users: UserInfo[];
  onLeaveRoom: () => void;
  onChangePlatform: () => void;
  activeTabId: number | null;
  isSwitching: boolean;
  error?: string;
}

export function DifferentPlatformPage({
  roomId,
  roomPlatform,
  currentPlatform,
  users,
  onLeaveRoom,
  onChangePlatform,
  activeTabId,
  isSwitching,
  error,
}: DifferentPlatformPageProps) {
  const [copiedCode, setCopiedCode] = useState(false);

  const handleCopyCode = async () => {
    try {
      await navigator.clipboard.writeText(roomId);
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 2000);
    } catch (err) {
      console.error('Failed to copy:', err);
    }
  };

  const roomPlatformLabel = getPlatformLabel(roomPlatform);
  const currentPlatformLabel = getPlatformLabel(currentPlatform);

  return (
    <div className="flex flex-col flex-1 p-6">
      {/* Header with title and leave button */}
      <div className="flex items-start justify-between mb-4">
        <div className="space-y-1">
          <h1 className="text-xl font-bold text-foreground">Room</h1>
          <p className="text-sm text-muted-foreground flex items-center gap-2">
            <span className="h-2 w-2 rounded-full bg-green-500 shrink-0" />
            Watching on {roomPlatformLabel}
          </p>
        </div>
        <Button
          variant="ghost"
          size="sm"
          onClick={onLeaveRoom}
          className="h-8 px-2"
        >
          <LogOut className="h-4 w-4" />
        </Button>
      </div>

      {/* Room Code & Tab Sync */}
      <div className="grid grid-cols-2 gap-3 mb-4">
        <Card>
          <CardHeader className="p-3 pb-1">
            <CardTitle className="text-sm font-medium flex items-center">
              <LayoutDashboard className="h-4 w-4 mr-2" />
              Room Code
            </CardTitle>
          </CardHeader>
          <CardContent className="p-3 pt-0">
            <div className="flex items-center justify-between">
              <div className="text-lg font-mono font-bold tracking-widest">
                {roomId}
              </div>
              <Button
                variant="ghost"
                size="icon"
                onClick={handleCopyCode}
                className="h-7 w-7"
              >
                {copiedCode ? (
                  <Check className="h-3.5 w-3.5 text-green-500" />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )}
              </Button>
            </div>
          </CardContent>
        </Card>

        <Card className="flex flex-col items-center justify-center p-3">
          <CardTitle className="text-sm font-medium flex items-center mb-2">
            <MonitorPlay className="h-4 w-4 mr-2" />
            Tab Synced
          </CardTitle>
          <TooltipProvider>
            <Tooltip>
              <TooltipTrigger asChild>
                <span>
                  <Switch
                    id="tab-sync"
                    checked={false}
                    disabled
                  />
                </span>
              </TooltipTrigger>
              <TooltipContent>
                Tab doesn&apos;t match {roomPlatformLabel}
              </TooltipContent>
            </Tooltip>
          </TooltipProvider>
        </Card>
      </div>

      {/* Users List */}
      <Card className="mb-4">
        <CardHeader className="pb-2">
          <CardTitle className="text-sm font-medium flex items-center">
            <Users className="h-4 w-4 mr-2" />
            Users
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="flex gap-3 flex-wrap">
            {users.map((user) => {
              const avatarSrc = getTeamAvatar(user.name);
              return (
                <div
                  key={user.id}
                  className="flex flex-col items-center gap-1 min-w-0"
                >
                  <Avatar className="h-7 w-7 text-xs">
                    {avatarSrc && (
                      <AvatarImage src={avatarSrc} alt={user.name} className="object-cover" />
                    )}
                    <AvatarFallback>{user.name.charAt(0).toUpperCase()}</AvatarFallback>
                  </Avatar>
                  <span className="text-xs text-muted-foreground truncate max-w-15">
                    {user.name}
                  </span>
                </div>
              );
            })}
          </div>
        </CardContent>
      </Card>

      {/* Switch Platform & Navigate Here */}
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-sm font-medium flex items-center">
            <ArrowRightLeft className="h-4 w-4 mr-2" />
            Switch Platform
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <p className="text-xs text-muted-foreground">
            Switch room platform to {currentPlatformLabel} and move all users here
          </p>
          <Button
            onClick={onChangePlatform}
            disabled={isSwitching || activeTabId === null}
            aria-busy={isSwitching}
            className="w-full"
          >
            {isSwitching ? (
              <Spinner aria-label={`Switching to ${currentPlatformLabel}`} />
            ) : (
              <>
                <ArrowRightLeft className="mr-2 h-4 w-4" />
                Switch to {currentPlatformLabel}
              </>
            )}
          </Button>
          {error && (
            <p className="text-xs text-destructive">{error}</p>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
