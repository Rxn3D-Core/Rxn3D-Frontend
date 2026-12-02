"use client"

import React, { useState, useRef, useCallback, useEffect } from "react"
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import { Textarea } from "@/components/ui/textarea"
import { Paperclip, Upload, X, Trash2, FileText } from "lucide-react"

export interface STLFile {
  file: File
  url: string
  description?: string
}

interface STLFileSelectionModalProps {
  isOpen: boolean
  onClose: () => void
  onConfirm: (files: STLFile[]) => void
  /** Select the STL impression without uploading files yet. */
  onUploadLater?: () => void
  productId: string
  arch: "maxillary" | "mandibular"
  impressionName: string
  existingFiles?: STLFile[]
}

export function STLFileSelectionModal({
  isOpen,
  onClose,
  onConfirm,
  onUploadLater,
  productId,
  arch,
  impressionName,
  existingFiles = [],
}: STLFileSelectionModalProps) {
  const [stlFiles, setStlFiles] = useState<STLFile[]>(existingFiles)
  const [description, setDescription] = useState("")
  const fileInputRef = useRef<HTMLInputElement>(null)

  // Reset state when modal opens/closes
  useEffect(() => {
    if (isOpen) {
      setStlFiles(existingFiles)
      setDescription("")
    }
  }, [isOpen, existingFiles])

  // Cleanup object URLs on unmount
  useEffect(() => {
    return () => {
      stlFiles.forEach(({ url }) => {
        if (url.startsWith("blob:")) {
          URL.revokeObjectURL(url)
        }
      })
    }
  }, [stlFiles])

  const handleFileChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const files = event.target.files
    if (files && files.length > 0) {
      const newFiles = Array.from(files).map(file => ({
        file,
        url: URL.createObjectURL(file),
        description: "",
      }))
      const combined = [...stlFiles, ...newFiles]
      setStlFiles(combined)
      onConfirm(combined)
      onClose()
    }
    if (fileInputRef.current) {
      fileInputRef.current.value = ""
    }
  }

  const handleUploadButtonClick = () => {
    fileInputRef.current?.click()
  }

  const handleDragOver = useCallback((event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault()
    event.stopPropagation()
    event.dataTransfer.dropEffect = "copy"
  }, [])

  const handleDrop = useCallback((event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault()
    event.stopPropagation()
    const files = event.dataTransfer.files
    if (files && files.length > 0) {
      const newFiles = Array.from(files).map(file => ({
        file,
        url: URL.createObjectURL(file),
        description: "",
      }))
      const combined = [...stlFiles, ...newFiles]
      setStlFiles(combined)
      onConfirm(combined)
      onClose()
    }
  }, [stlFiles, onConfirm, onClose])

  const handleDeleteFile = (url: string) => {
    setStlFiles(prev => {
      const fileToRemove = prev.find(f => f.url === url)
      if (fileToRemove && fileToRemove.url.startsWith("blob:")) {
        URL.revokeObjectURL(fileToRemove.url)
      }
      return prev.filter(f => f.url !== url)
    })
  }

  const handleConfirm = () => {
    onConfirm(stlFiles)
    onClose()
  }

  const handleCancel = () => {
    // Cleanup blob URLs for files that weren't confirmed
    stlFiles.forEach(({ url }) => {
      if (url.startsWith("blob:") && !existingFiles.find(ef => ef.url === url)) {
        URL.revokeObjectURL(url)
      }
    })
    setStlFiles(existingFiles)
    setDescription("")
    onClose()
  }

  const handleUploadLater = () => {
    stlFiles.forEach(({ url }) => {
      if (url.startsWith("blob:") && !existingFiles.find(ef => ef.url === url)) {
        URL.revokeObjectURL(url)
      }
    })
    setStlFiles(existingFiles)
    setDescription("")
    onUploadLater?.()
    onClose()
  }

  return (
    <Dialog open={isOpen} onOpenChange={handleCancel}>
      <DialogContent className="max-w-2xl p-0">
        <DialogHeader className="p-6 pb-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <Paperclip className="w-5 h-5 text-gray-700" />
              <div>
                <DialogTitle className="text-xl font-semibold">
                  {impressionName ? `${impressionName} — Attach Files` : "Attach Files"}
                </DialogTitle>
                {stlFiles.length > 0 && (
                  <p className="text-sm text-blue-600 font-medium mt-0.5">
                    {stlFiles.length} file{stlFiles.length !== 1 ? "s" : ""} attached
                  </p>
                )}
              </div>
            </div>
            <Button
              variant="ghost"
              size="sm"
              className="h-8 w-8 p-0"
              onClick={handleCancel}
            >
              <X className="w-4 h-4" />
            </Button>
          </div>
          <p className="text-sm text-gray-600 mt-2">
            Upload STL, PLY, OBJ, or other 3D scan files, photos or documents related to this treatment.
          </p>
        </DialogHeader>

        <div className="px-6 pb-6 space-y-6">
          {/* Drag & Drop Area */}
          <div
            className="border-2 border-dashed border-gray-300 rounded-lg p-12 text-center cursor-pointer hover:border-gray-400 transition-colors"
            onDragOver={handleDragOver}
            onDrop={handleDrop}
            onClick={handleUploadButtonClick}
          >
            <Upload className="w-12 h-12 text-gray-400 mx-auto mb-4" />
            <p className="text-sm text-gray-500 mb-2">Drag & drop files here</p>
            <p className="text-sm text-gray-500">or click to browse files.</p>
          </div>

          {/* Description Field */}
          <Textarea
            placeholder="Label or describe this attachment"
            className="w-full"
            rows={4}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />

          {/* Attached Files List (if any) */}
          {stlFiles.length > 0 && (
            <div className="space-y-2">
              <p className="text-sm font-medium text-gray-700">
                Attached Files ({stlFiles.length})
              </p>
              <div className="space-y-2 max-h-48 overflow-y-auto">
                {stlFiles.map((stlFile, idx) => (
                  <div
                    key={stlFile.url}
                    className="flex items-center justify-between p-3 bg-gray-50 rounded-lg border border-gray-200"
                  >
                    <div className="flex items-center gap-3 flex-1 min-w-0">
                      <FileText className="w-5 h-5 text-gray-400 flex-shrink-0" />
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-medium text-gray-900 truncate">
                          {stlFile.file.name}
                        </p>
                        <p className="text-xs text-gray-500">
                          {(stlFile.file.size / 1024 / 1024).toFixed(2)} MB
                        </p>
                      </div>
                    </div>
                    <Button
                      variant="ghost"
                      size="sm"
                      className="h-8 w-8 p-0 flex-shrink-0"
                      onClick={() => handleDeleteFile(stlFile.url)}
                    >
                      <Trash2 className="w-4 h-4 text-red-500" />
                    </Button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Action Buttons */}
          <div className="flex justify-end gap-3 pt-4 border-t">
            {onUploadLater ? (
              <Button
                variant="outline"
                onClick={handleUploadLater}
                className="px-6"
              >
                Upload later
              </Button>
            ) : null}
            <Button
              variant="outline"
              onClick={handleCancel}
              className="px-6"
            >
              Cancel
            </Button>
            {stlFiles.length > 0 && (
              <Button
                onClick={handleConfirm}
                className="bg-[linear-gradient(256.66deg,#2AA6DE_0%,#82298D_50%,#C9539F_100%)] hover:brightness-110 text-white px-6"
              >
                Done
              </Button>
            )}
          </div>
        </div>

        {/* Hidden file input */}
        <input
          type="file"
          style={{ display: "none" }}
          onChange={handleFileChange}
          multiple
          accept=".stl,.ply,.obj,.3mf,.glb,.gltf,.fbx,.dae,.off,.3ds,.3dobject,.dcm"
          ref={fileInputRef}
        />
      </DialogContent>
    </Dialog>
  )
}
