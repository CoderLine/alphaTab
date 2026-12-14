#nullable enable
using System;
using System.Collections.Generic;
using System.Collections.Immutable;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Reflection.Metadata;
using System.Reflection.PortableExecutable;
using System.Text;
using System.Xml;
using System.Xml.Linq;
using Microsoft.Build.Framework;
using Microsoft.Build.Utilities;

/// <summary>
/// Removes the entries of a compiler-generated XML documentation file that describe members
/// package users cannot see: everything that is not public or protected, and every member of
/// such a type. Visibility is read from the compiled assembly's metadata, entries are matched by
/// their documentation comment ID. Entries whose ID the task cannot match to a metadata member
/// are kept and reported as a warning.
/// </summary>
public class FilterDocumentationToPublicApi : Task
{
    /// <summary>The compiled assembly the documentation file belongs to.</summary>
    [Required]
    public string AssemblyFile { get; set; } = "";

    /// <summary>The documentation file, rewritten in place.</summary>
    [Required]
    public string DocumentationFile { get; set; } = "";

    public override bool Execute()
    {
        var visible = new HashSet<string>(StringComparer.Ordinal);
        var hidden = new HashSet<string>(StringComparer.Ordinal);
        using (var stream = File.OpenRead(AssemblyFile))
        using (var pe = new PEReader(stream))
        {
            CollectMembers(pe.GetMetadataReader(), visible, hidden);
        }

        var document = XDocument.Load(DocumentationFile, LoadOptions.PreserveWhitespace);
        var members = document.Root?.Element("members");
        if (members == null)
        {
            return true;
        }

        var removed = 0;
        var kept = 0;
        var unknown = new List<string>();
        foreach (var member in members.Elements("member").ToList())
        {
            var id = (string?)member.Attribute("name") ?? "";
            if (hidden.Contains(id))
            {
                if (member.PreviousNode is XText whitespace && string.IsNullOrWhiteSpace(whitespace.Value))
                {
                    whitespace.Remove();
                }
                member.Remove();
                removed++;
            }
            else
            {
                kept++;
                if (!visible.Contains(id) && !id.StartsWith("N:", StringComparison.Ordinal))
                {
                    unknown.Add(id);
                }
            }
        }

        if (unknown.Count > 0)
        {
            Log.LogWarning(
                "{0}: {1} documentation entries match no member of {2} and are kept: {3}",
                DocumentationFile, unknown.Count, Path.GetFileName(AssemblyFile),
                string.Join(", ", unknown.Take(10)));
        }

        if (removed > 0)
        {
            var settings = new XmlWriterSettings
            {
                Encoding = new UTF8Encoding(false),
                NewLineHandling = NewLineHandling.None
            };
            using var writer = XmlWriter.Create(DocumentationFile, settings);
            document.Save(writer);
        }

        Log.LogMessage(MessageImportance.Normal,
            "{0}: kept {1} public documentation entries, removed {2} internal ones",
            DocumentationFile, kept, removed);
        return !Log.HasLoggedErrors;
    }

    private static void CollectMembers(MetadataReader reader, HashSet<string> visible, HashSet<string> hidden)
    {
        var provider = new DocumentationIdTypeProvider(reader);
        foreach (var typeHandle in reader.TypeDefinitions)
        {
            var type = reader.GetTypeDefinition(typeHandle);
            var typeName = provider.GetTypeFromDefinition(reader, typeHandle, 0);
            var typeVisible = IsTypeVisible(reader, type);
            (typeVisible ? visible : hidden).Add("T:" + typeName);

            foreach (var fieldHandle in type.GetFields())
            {
                var field = reader.GetFieldDefinition(fieldHandle);
                var access = field.Attributes & FieldAttributes.FieldAccessMask;
                var isVisible = typeVisible && (access == FieldAttributes.Public ||
                                                access == FieldAttributes.Family ||
                                                access == FieldAttributes.FamORAssem);
                (isVisible ? visible : hidden).Add("F:" + typeName + "." + reader.GetString(field.Name));
            }

            foreach (var methodHandle in type.GetMethods())
            {
                var method = reader.GetMethodDefinition(methodHandle);
                var name = reader.GetString(method.Name);
                var isVisible = typeVisible && IsMethodVisible(method.Attributes, name);
                (isVisible ? visible : hidden).Add("M:" + typeName + "." + MethodId(reader, provider, method, name));
            }

            foreach (var propertyHandle in type.GetProperties())
            {
                var property = reader.GetPropertyDefinition(propertyHandle);
                var accessors = property.GetAccessors();
                var isVisible = typeVisible && (IsAccessorVisible(reader, accessors.Getter) ||
                                                IsAccessorVisible(reader, accessors.Setter));
                var signature = property.DecodeSignature(provider, null);
                var id = "P:" + typeName + "." + MemberName(reader.GetString(property.Name)) +
                         ParameterList(signature.ParameterTypes);
                (isVisible ? visible : hidden).Add(id);
            }

            foreach (var eventHandle in type.GetEvents())
            {
                var ev = reader.GetEventDefinition(eventHandle);
                var accessors = ev.GetAccessors();
                var isVisible = typeVisible && (IsAccessorVisible(reader, accessors.Adder) ||
                                                IsAccessorVisible(reader, accessors.Remover));
                (isVisible ? visible : hidden).Add("E:" + typeName + "." + MemberName(reader.GetString(ev.Name)));
            }
        }
    }

    private static bool IsTypeVisible(MetadataReader reader, TypeDefinition type)
    {
        switch (type.Attributes & TypeAttributes.VisibilityMask)
        {
            case TypeAttributes.Public:
                return true;
            case TypeAttributes.NestedPublic:
            case TypeAttributes.NestedFamily:
            case TypeAttributes.NestedFamORAssem:
                return IsTypeVisible(reader, reader.GetTypeDefinition(type.GetDeclaringType()));
            default:
                return false;
        }
    }

    private static bool IsMethodVisible(MethodAttributes attributes, string name)
    {
        var access = attributes & MethodAttributes.MemberAccessMask;
        if (access == MethodAttributes.Public || access == MethodAttributes.Family ||
            access == MethodAttributes.FamORAssem)
        {
            return true;
        }

        // Explicit interface implementations are private but reachable through the interface.
        return access == MethodAttributes.Private && (attributes & MethodAttributes.Virtual) != 0 &&
               name.IndexOf('.') > 0;
    }

    private static bool IsAccessorVisible(MetadataReader reader, MethodDefinitionHandle handle)
    {
        if (handle.IsNil)
        {
            return false;
        }

        var method = reader.GetMethodDefinition(handle);
        return IsMethodVisible(method.Attributes, reader.GetString(method.Name));
    }

    private static string MethodId(MetadataReader reader, DocumentationIdTypeProvider provider,
        MethodDefinition method, string name)
    {
        var id = new StringBuilder();
        id.Append(name == ".ctor" ? "#ctor" : name == ".cctor" ? "#cctor" : MemberName(name));
        var genericArity = method.GetGenericParameters().Count;
        if (genericArity > 0)
        {
            id.Append("``").Append(genericArity);
        }

        var signature = method.DecodeSignature(provider, null);
        id.Append(ParameterList(signature.ParameterTypes));
        if (name == "op_Implicit" || name == "op_Explicit")
        {
            id.Append('~').Append(signature.ReturnType);
        }

        return id.ToString();
    }

    /// <summary>Explicit interface implementation names use '#' where metadata names use '.'.</summary>
    private static string MemberName(string name)
    {
        return name.Replace('.', '#').Replace('<', '{').Replace('>', '}').Replace(',', '@');
    }

    private static string ParameterList(ImmutableArray<string> parameters)
    {
        return parameters.Length == 0 ? "" : "(" + string.Join(",", parameters) + ")";
    }

    /// <summary>Formats signature types the way documentation comment IDs spell them.</summary>
    private sealed class DocumentationIdTypeProvider : ISignatureTypeProvider<string, object?>
    {
        private readonly MetadataReader _reader;

        public DocumentationIdTypeProvider(MetadataReader reader)
        {
            _reader = reader;
        }

        public string GetPrimitiveType(PrimitiveTypeCode typeCode)
        {
            return "System." + (typeCode switch
            {
                PrimitiveTypeCode.IntPtr => "IntPtr",
                PrimitiveTypeCode.UIntPtr => "UIntPtr",
                _ => typeCode.ToString()
            });
        }

        public string GetTypeFromDefinition(MetadataReader reader, TypeDefinitionHandle handle, byte rawTypeKind)
        {
            var type = reader.GetTypeDefinition(handle);
            var name = reader.GetString(type.Name);
            if (type.IsNested)
            {
                return GetTypeFromDefinition(reader, type.GetDeclaringType(), rawTypeKind) + "." + name;
            }

            var ns = reader.GetString(type.Namespace);
            return ns.Length == 0 ? name : ns + "." + name;
        }

        public string GetTypeFromReference(MetadataReader reader, TypeReferenceHandle handle, byte rawTypeKind)
        {
            var type = reader.GetTypeReference(handle);
            var name = reader.GetString(type.Name);
            if (type.ResolutionScope.Kind == HandleKind.TypeReference)
            {
                return GetTypeFromReference(reader, (TypeReferenceHandle)type.ResolutionScope, rawTypeKind) + "." + name;
            }

            var ns = reader.GetString(type.Namespace);
            return ns.Length == 0 ? name : ns + "." + name;
        }

        public string GetTypeFromSpecification(MetadataReader reader, object? genericContext,
            TypeSpecificationHandle handle, byte rawTypeKind)
        {
            return reader.GetTypeSpecification(handle).DecodeSignature(this, genericContext);
        }

        public string GetGenericInstantiation(string genericType, ImmutableArray<string> typeArguments)
        {
            var result = new StringBuilder();
            var next = 0;
            foreach (var segment in genericType.Split('.'))
            {
                if (result.Length > 0)
                {
                    result.Append('.');
                }

                var tick = segment.IndexOf('`');
                if (tick < 0)
                {
                    result.Append(segment);
                    continue;
                }

                var arity = int.Parse(segment.Substring(tick + 1));
                result.Append(segment, 0, tick).Append('{');
                result.Append(string.Join(",", typeArguments.Skip(next).Take(arity)));
                result.Append('}');
                next += arity;
            }

            return result.ToString();
        }

        public string GetSZArrayType(string elementType) => elementType + "[]";

        public string GetArrayType(string elementType, ArrayShape shape)
        {
            var dimensions = new string[shape.Rank];
            for (var i = 0; i < shape.Rank; i++)
            {
                var lowerBound = i < shape.LowerBounds.Length ? shape.LowerBounds[i] : 0;
                var size = i < shape.Sizes.Length ? (lowerBound + shape.Sizes[i] - 1).ToString() : "";
                dimensions[i] = lowerBound + ":" + size;
            }

            return elementType + "[" + string.Join(",", dimensions) + "]";
        }

        public string GetByReferenceType(string elementType) => elementType + "@";

        public string GetPointerType(string elementType) => elementType + "*";

        public string GetPinnedType(string elementType) => elementType;

        public string GetModifiedType(string modifier, string unmodifiedType, bool isRequired) => unmodifiedType;

        public string GetGenericTypeParameter(object? genericContext, int index) => "`" + index;

        public string GetGenericMethodParameter(object? genericContext, int index) => "``" + index;

        public string GetFunctionPointerType(MethodSignature<string> signature) => "=FUNC:" + signature.ReturnType;
    }
}
