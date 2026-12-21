"use client";

import { useFormContext } from "react-hook-form";
import {
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { ImageUploadField } from "./ImageUploadField";
import { TagsInput } from "./TagsInput";
import {
  MAX_DESCRIPTION_LEN,
  MAX_TITLE_LEN,
  STEP_LABELS,
  TOTAL_STEPS,
  type FormValues,
} from "./schema";
import type { CampaignTagsState } from "./useCampaignTags";
import type { ImageUploadState } from "./useImageUpload";

/**
 * Text for a field's polite live region. It changes only when the length
 * crosses 90% of the limit, reaches it or goes over, so screen readers hear
 * it once per threshold instead of on every keystroke.
 */
function limitAnnouncement(length: number, max: number): string {
  if (length > max) return `Over the ${max} character limit.`;
  if (length === max) return `Character limit of ${max} reached.`;
  if (length >= max * 0.9) return `Approaching the ${max} character limit.`;
  return "";
}

interface DetailsStepProps {
  active: boolean;
  disabled?: boolean;
  /** Receives the step heading, which the wizard focuses when this step opens. */
  headingRef?: React.Ref<HTMLHeadingElement>;
  tags: CampaignTagsState;
  upload: ImageUploadState;
}

/** Step 1: title, description, category, tags, cover image and social links. */
export function DetailsStep({ active, disabled, headingRef, tags, upload }: DetailsStepProps) {
  const form = useFormContext<FormValues>();
  const titleLen = (form.watch("title") ?? "").length;

  return (
    <div className={cn("space-y-4", !active && "hidden")}>
      {active && (
        <h3
          ref={headingRef}
          tabIndex={-1}
          className="text-sm font-semibold focus:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-sm"
        >
          Step 1 of {TOTAL_STEPS}: {STEP_LABELS[1]}
        </h3>
      )}
      <FormField
        control={form.control}
        name="title"
        render={({ field }) => (
          <FormItem>
            <div className="flex items-center justify-between">
              <FormLabel>Campaign Title</FormLabel>
              {/* FormDescription puts the counter in the input's aria-describedby. */}
              <FormDescription
                className={cn(
                  "text-xs tabular-nums",
                  titleLen > MAX_TITLE_LEN ? "text-destructive" : "text-muted-foreground",
                )}
              >
                {titleLen}/{MAX_TITLE_LEN}
              </FormDescription>
            </div>
            <FormControl>
              <Input
                placeholder="Flood Relief 2024"
                maxLength={MAX_TITLE_LEN}
                {...field}
                disabled={disabled}
              />
            </FormControl>
            <FormMessage />
            <span className="sr-only" aria-live="polite">
              {limitAnnouncement(titleLen, MAX_TITLE_LEN)}
            </span>
          </FormItem>
        )}
      />
      <FormField
        control={form.control}
        name="description"
        render={({ field }) => {
          const descValue = field.value ?? "";
          const descLength = descValue.length;
          const remaining = MAX_DESCRIPTION_LEN - descLength;
          const isWarning = remaining < 20 && descLength <= MAX_DESCRIPTION_LEN;
          const isOverLimit = descLength > MAX_DESCRIPTION_LEN;

          return (
            <FormItem>
              <FormLabel>Campaign Description</FormLabel>
              <FormControl>
                <textarea
                  placeholder="Provide a detailed description of the campaign..."
                  rows={3}
                  className="flex min-h-[80px] w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 resize-none"
                  {...field}
                  disabled={disabled}
                />
              </FormControl>
              <div className="flex items-center justify-between text-xs">
                <FormMessage />
                <FormDescription
                  className={cn(
                    "text-xs tabular-nums transition-colors ml-auto",
                    isOverLimit
                      ? "text-destructive font-semibold"
                      : isWarning
                        ? "text-amber-600 dark:text-amber-400 font-medium"
                        : "text-muted-foreground",
                  )}
                >
                  {descLength} / {MAX_DESCRIPTION_LEN} characters
                </FormDescription>
              </div>
              <span className="sr-only" aria-live="polite">
                {limitAnnouncement(descLength, MAX_DESCRIPTION_LEN)}
              </span>
            </FormItem>
          );
        }}
      />
      <FormField
        control={form.control}
        name="category"
        render={({ field }) => (
          <FormItem>
            <FormLabel>Category (Optional)</FormLabel>
            <FormControl>
              <select
                className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                {...field}
                disabled={disabled}
              >
                <option value="">Select Category</option>
                <option value="medical">Medical</option>
                <option value="food">Food</option>
                <option value="shelter">Shelter</option>
                <option value="education">Education</option>
                <option value="relief">Relief</option>
                <option value="other">Other</option>
              </select>
            </FormControl>
            <FormMessage />
          </FormItem>
        )}
      />

      <TagsInput state={tags} disabled={disabled} />

      <ImageUploadField upload={upload} disabled={disabled} />

      <FormField
        control={form.control}
        name="website"
        render={({ field }) => (
          <FormItem>
            <FormLabel>Website (Optional)</FormLabel>
            <FormControl>
              <Input placeholder="https://myrelief.org" {...field} disabled={disabled} />
            </FormControl>
            <FormMessage />
          </FormItem>
        )}
      />
      <FormField
        control={form.control}
        name="twitter"
        render={({ field }) => (
          <FormItem>
            <FormLabel>Twitter Link (Optional)</FormLabel>
            <FormControl>
              <Input placeholder="https://twitter.com/mycampaign" {...field} disabled={disabled} />
            </FormControl>
            <FormMessage />
          </FormItem>
        )}
      />
    </div>
  );
}
