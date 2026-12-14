import { useState, useId, useRef } from "react";
import { Button } from "@/components/ui/button";
import { Upload, Loader2 } from "lucide-react";
import { toast } from "sonner";

interface FileUploadButtonProps {
  onUploadComplete: (url: string) => void;
  accept?: string;
  maxSizeMB?: number;
  className?: string;
}

export function FileUploadButton({
  onUploadComplete,
  accept = "image/*,video/*",
  maxSizeMB = 10,
  className,
}: FileUploadButtonProps) {
  const [isUploading, setIsUploading] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const handleFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    // Validate file size
    const maxSizeBytes = maxSizeMB * 1024 * 1024;
    if (file.size > maxSizeBytes) {
      toast.error(`File size must be less than ${maxSizeMB}MB`);
      return;
    }

    setIsUploading(true);

    try {
      // Step 1: Get presigned upload URL and object metadata
      const uploadResponse = await fetch("/api/objects/upload", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
      });

      if (!uploadResponse.ok) {
        const errorData = await uploadResponse.json().catch(() => ({}));
        throw new Error(errorData.error || "Failed to get upload URL");
      }

      const { uploadURL, objectId, objectPath } = await uploadResponse.json();

      // Step 2: Upload file directly to object storage
      const putResponse = await fetch(uploadURL, {
        method: "PUT",
        body: file,
        headers: {
          "Content-Type": file.type,
        },
      });

      if (!putResponse.ok) {
        throw new Error("Failed to upload file to storage");
      }

      // Step 3: Set ACL policy to make it publicly accessible
      const aclResponse = await fetch("/api/objects/acl", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ objectId }),
      });

      if (!aclResponse.ok) {
        const errorData = await aclResponse.json().catch(() => ({}));
        throw new Error(errorData.error || "Failed to set file permissions");
      }

      // Step 4: Return full URL
      const fullURL = `${window.location.origin}${objectPath}`;
      
      toast.success("File uploaded successfully");
      onUploadComplete(fullURL);
      
      // Reset input
      e.target.value = "";
    } catch (error) {
      console.error("Upload error:", error);
      const message = error instanceof Error ? error.message : "Failed to upload file";
      toast.error(message);
    } finally {
      setIsUploading(false);
    }
  };

  return (
    <>
      <input
        ref={inputRef}
        type="file"
        accept={accept}
        onChange={handleFileSelect}
        className="hidden"
        disabled={isUploading}
      />
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={isUploading}
        className={className}
        onClick={() => inputRef.current?.click()}
      >
        {isUploading ? (
          <>
            <Loader2 className="w-4 h-4 mr-2 animate-spin" />
            Uploading...
          </>
        ) : (
          <>
            <Upload className="w-4 h-4 mr-2" />
            Upload File
          </>
        )}
      </Button>
    </>
  );
}
